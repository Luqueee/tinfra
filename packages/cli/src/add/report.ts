import type { AddDecision, AddEvent, AddOptions, Facts, Start } from 'tinfra/project';
import { log } from '../report';
import { paint, rich } from './prompt';

const label = (start: Start) => `${start.via} (${start.file})`;

const nothing = () => {};

/** Animates only ongoing I/O until stopped; fast operations, pipes and NO_COLOR don't draw a frame. */
function spin(message: string): () => void {
  if (!rich()) return nothing;
  const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  let frame = 0;
  const timer = setInterval(() => {
    process.stderr.write(
      `\r\x1b[2K${paint('cyan', frames[frame % frames.length] ?? '')} ${message}`,
    );
    frame += 1;
  }, 100);
  return () => {
    clearInterval(timer);
    if (frame > 0) process.stderr.write('\r\x1b[2K');
  };
}

function display(...lines: readonly string[]): void {
  process.stdout.write(`${lines.join('\n')}\n`);
}

/** Shows the files the user is about to approve, before doing any writes. */
function showWrites(template: readonly string[] | undefined, withoutEnv: readonly string[]): void {
  const update = template === undefined ? '' : `.env.example · ${template.join(', ')}`;
  if (!rich()) {
    log.info(`Files to write: tinfra.config.ts${update ? `; ${update}` : ''}`);
    return;
  }
  display('', paint('bold', 'Files to write'), '  tinfra.config.ts');
  if (template) display(`  ${update}`);
  if (withoutEnv.length) display(paint('dim', `No .env here · Needs ${withoutEnv.join(', ')}`));
  display('');
}
/** Present the project before any choices, without repeating the selected command. */
function showProject(name: string, facts: Facts): void {
  const { kind, evidence } = facts.classification;
  const rows = ['', `${paint('cyan', 'tinfra add')}   ${paint('bold', name)}`];
  if (kind !== 'service' && evidence.length) rows.push(paint('dim', evidence.join('; ')));
  if (facts.needs.length) rows.push(paint('dim', `Needs ${facts.needs.join(', ')}`));
  for (const note of facts.notes) rows.push(paint('dim', note));
  display(...rows);
}

function showStart(start: Start, alternatives: readonly Start[], run: string | undefined): void {
  const slow = start.buildsFirst === true ? paint('dim', ' · builds first') : '';
  display(
    `${start.via} ${paint('dim', `· ${start.file}`)}${slow}`,
    ...alternatives.map((other) => paint('dim', otherLine(other, run).trimStart())),
    '',
  );
}

function showOutcome(name: string, file: string): void {
  display(
    '',
    `Added ${paint('bold', name)} ${paint('dim', `· ${file}`)}`,
    paint('cyan', `tinfra test --only=${name}`),
    '',
  );
}

function showPort(port: AddDecision['port']): void {
  for (const line of portLine(port)) display(line.trimStart());
}

function portLine(port: AddDecision['port']): string[] {
  if (port.kind === 'env') return [`  port: Tinfra's free port goes in ${port.name}`];
  if (port.kind === 'container') return [`  port: ${port.port}`];
  return [`  port: not given (${port.why})`];
}

function otherLine(other: Start, run: string | undefined): string {
  if (run !== undefined) return `  not chosen: ${label(other)}; by --run=${run}`;
  const how =
    other.via === 'Compose'
      ? 'declare it with `tinfra compose`'
      : 'pick it with --run=local or --run=container';
  return `  not chosen: ${label(other)}; ${how}`;
}

/** What the command tells the developer before it asks: what was found, the evidence and what was left out. */
function describe(
  name: string,
  facts: Facts,
  decision: AddDecision,
  run: string | undefined,
): string[] {
  const { kind, evidence } = facts.classification;
  const slow =
    decision.start?.buildsFirst === true ? ', builds first so the first start is slow' : '';
  return [
    `${name}  ${kind}  (${evidence.join('; ') || 'no evidence'})`,
    ...(decision.start === undefined
      ? []
      : [`  ${decision.chosen}: ${label(decision.start)}${slow}`]),
    ...portLine(decision.port),
    ...decision.alternatives.map((other) => otherLine(other, run)),
    ...(facts.requiredEnv.length
      ? [`  needs variables this binding does not set: ${facts.requiredEnv.join(', ')}`]
      : []),
    ...(facts.needs.length ? [`  appears to need: ${facts.needs.join(', ')}`] : []),
    ...facts.notes.map((note) => `  note: ${note}`),
  ];
}

type Shown = Pick<AddOptions, 'yes' | 'run'>;

function showDecision(
  { name, facts, decision }: Extract<AddEvent, { type: 'decision' }>,
  { yes, run }: Shown,
): void {
  if (!rich()) for (const line of describe(name, facts, decision, run)) log.info(line);
  else if (decision.start !== undefined && yes) showPort(decision.port);
}

/** What was found and decided, before anything is written. */
function review(event: AddEvent, shown: Shown): void {
  if (event.type === 'project' && rich()) showProject(event.name, event.facts);
  if (event.type === 'start' && rich()) showStart(event.start, event.alternatives, shown.run);
  if (event.type === 'decision') showDecision(event, shown);
  if (event.type === 'refused') log.warn(event.reason);
}

function showDeclared(name: string, file: string): void {
  if (rich()) showOutcome(name, file);
  else log.success(`Declared "${name}" in ${file}. Try: tinfra test --only=${name}`);
}

/** The files to approve. */
function plan(event: AddEvent): void {
  if (event.type === 'template-skipped')
    log.warn(`.env.example lacks ${event.names.join(', ')}; rerun interactively to add them`);
  if (event.type === 'files') showWrites(event.template, event.withoutEnv);
}

/** What became of the files. */
function outcome(event: AddEvent): void {
  if (event.type === 'renamed')
    log.warn(`"${event.requested}" is already a binding: this one is "${event.name}"`);
  if (event.type === 'manual')
    log.warn(`${event.file} is not a shape that can be extended. Add this by hand:\n${event.text}`);
  if (event.type === 'declared') showDeclared(event.name, event.file);
  if (event.type === 'template-written') {
    const verb = event.created ? 'Created' : 'Extended';
    log.success(`${verb} .env.example (template only; Tinfra does not load it)`);
  }
}

/** Renders the progress of `addProject`; `stop` ends a running spinner. */
export function presenter(options: Shown) {
  let idle = nothing;
  const stop = () => {
    idle();
    idle = nothing;
  };
  const onEvent = (event: AddEvent) => {
    stop();
    if (event.type === 'inspecting') idle = spin('Inspecting the project…');
    else if (event.type === 'writing') idle = spin('Writing tinfra.config.ts…');
    else {
      review(event, options);
      plan(event);
      outcome(event);
    }
  };
  return { onEvent, stop };
}
