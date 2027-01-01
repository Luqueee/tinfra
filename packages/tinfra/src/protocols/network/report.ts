import { inspect } from 'node:util';
import { tagError, TinfraError } from '../../runtime/errors';
import type { SurvivalReport, SurvivalTry } from './model';
import { FAULTS } from './wire';

const COLUMNS = ['twice at once', ...FAULTS] as const;
const MARKS = { passed: '✓', broken: '✗', refused: '–', skipped: '–', missed: '?' };
/** How many refused changes to list. */
const SHOWN = 8;

/** What `survives` rejects with, after trying everything, when something broke. */
export class Fragile extends TinfraError {
  static {
    tagError(this, 'Fragile');
  }

  declare readonly code: 'fragile';

  constructor(readonly report: SurvivalReport) {
    super('fragile', String(report));
    this.name = 'Fragile';
  }
}

interface Facts extends Pick<SurvivalReport, 'durationMs' | 'seed'> {
  /** After the small changes, the application refused even the example. */
  readonly usedUp: boolean;
  /** What the proxy would not carry, as `service protocol`. */
  readonly refused?: ReadonlySet<string>;
}

export function createReport(
  tries: readonly SurvivalTry[],
  { usedUp, refused = new Set(), ...facts }: Facts,
): SurvivalReport {
  const broken = tries.filter(({ result }) => result === 'broken');
  const report = { tries, broken, ...facts };
  // What the proxy refuses from now on is not part of this report.
  const carried = [...refused];
  return { ...report, toString: () => render(report, usedUp, carried) };
}

function show(value: unknown): string {
  const text = inspect(value, { breakLength: Infinity, compact: true });
  return text.length > 30 ? `${text.slice(0, 30)}…` : text;
}

/** `total: 0` */
export const describeChange = ({ field, to }: NonNullable<SurvivalTry['change']>) =>
  `${field || 'example'}: ${show(to)}`;

function groupBy<Item>(items: readonly Item[], keyOf: (item: Item) => string): Map<string, Item[]> {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

const ofResult = (tries: readonly SurvivalTry[], result: SurvivalTry['result']) =>
  tries.filter((one) => one.result === result);

function render(
  { tries, broken, durationMs, seed }: SurvivalReport,
  usedUp: boolean,
  refused: readonly string[],
): string {
  const skipped = ofResult(tries, 'skipped').length;
  const missed = ofResult(tries, 'missed').length;
  const done = ofResult(tries, 'passed').length + broken.length;
  const title =
    broken.length > 0
      ? `Breaks in ${broken.length} of ${done} tries`
      : `Survives all ${done} tries`;
  const lines = [`${title}  ${(durationMs / 1000).toFixed(1)}s`, '', ...table(tries), ''];
  if (seed !== undefined) lines.push(...summarizeChanges(tries, seed), '');
  lines.push(...explain(broken));
  if (usedUp) {
    lines.push(
      'The application ended up refusing even the example: it ran out of something, such as stock. ' +
        'Create it in `given`',
    );
  }
  if (skipped > 0) lines.push(`– ${skipped} not tried: another variant makes the same call`);
  if (missed > 0) lines.push(`? ${missed} not tried: the call did not happen again`);
  if (refused.length > 0) lines.push(`– refused, not carried: ${refused.join(', ')}`);
  return lines
    .map((line) => line.trimEnd())
    .join('\n')
    .trimEnd();
}

function summarizeChanges(tries: readonly SurvivalTry[], seed: number): string[] {
  const changes = tries.filter(({ change, fault }) => change && !fault);
  const refused = ofResult(changes, 'refused').map(({ variant }) => variant);
  const counts = [
    `${changes.length} small ${changes.length === 1 ? 'change' : 'changes'}`,
    `${MARKS.passed} ${ofResult(changes, 'passed').length}`,
    `${MARKS.broken} ${ofResult(changes, 'broken').length}`,
    `refused ${refused.length}`,
    `seed ${seed}`,
  ];
  const more = refused.length > SHOWN ? ' …' : '';
  const listed = `  refused: ${refused.slice(0, SHOWN).join(' · ')}${more}`;
  return [counts.join('   '), ...(refused.length > 0 ? [listed] : [])];
}

/** For each variant, one row for its clients and one for each of its calls. */
function table(tries: readonly SurvivalTry[]): string[] {
  const faults = tries.filter(({ fault }) => fault);
  const rows = [...groupBy(faults, ({ variant }) => variant)].flatMap(([variant, own]) => [
    [variant, own.filter(({ call }) => !call)] as const,
    ...groupBy(
      own.filter(({ call }) => call),
      ({ call, like }) => `  ${like ? `same calls as ${like}` : call ? nameOf(call) : ''}`,
    ),
  ]);
  const width = Math.max(...rows.map(([label]) => label.length));
  const cells = (row: readonly SurvivalTry[]) =>
    COLUMNS.map((column) => {
      const one = row.find(({ fault }) => fault === column);
      return (one ? MARKS[one.result] : '').padEnd(column.length);
    });
  return [
    [''.padEnd(width), ...COLUMNS].join('   '),
    ...rows.map(([label, row]) => [label.padEnd(width), ...cells(row)].join('   ')),
  ];
}

const nameOf = ({ service, operation, turn }: NonNullable<SurvivalTry['call']>) =>
  `${operation} → ${service}${turn > 0 ? ` (call ${turn + 1})` : ''}`;

const consequence = ({ clients, fault, wrong = '' }: SurvivalTry) =>
  [story(clients, fault === 'twice at once'), ...wrong.split('\n')]
    .map((line) => `    ${line}`)
    .join('\n');

/** Tries with the same consequence are told once. */
function explain(broken: readonly SurvivalTry[]): string[] {
  return [...groupBy(broken, consequence)].flatMap(([told, same]) => [
    ...same.map((one) => `✗ ${one.variant}${cause(one)}`),
    told,
    '',
  ]);
}

function cause({ change, fault, call }: SurvivalTry): string {
  if (change && !fault) return ` instead of ${show(change.from)}`;
  if (!call) return ': two clients at once';
  const { service, operation, turn } = call;
  const what = turn > 0 ? `${operation} (call ${turn + 1})` : operation;
  if (fault === 'unreachable') return `: ${what} never reached ${service}`;
  if (fault === 'reply lost') return `: ${service} did ${what}, but its reply was lost`;
  return `: ${service} answered 503 to ${what}`;
}

function story(clients: readonly string[], twice: boolean): string {
  const [first, second, third] = clients;
  if (twice) {
    const again = third === undefined ? '' : `, then one tried again and got ${third}`;
    return `The clients saw ${first} and ${second}${again}`;
  }
  const again = second === undefined ? '' : `, tried again and got ${second}`;
  return `The client saw ${first}${again}`;
}
