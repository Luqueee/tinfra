import { isDockerfile } from '../../inspect';
import type { Facts, Kind, PortSetting, Start } from '../../inspect';
import { answerRequired, approve, pose } from './ask';
import type { AddDecision, AddOptions, AddPort, AddQuestion } from './types';

const envName = /^[A-Z][A-Z0-9_]*$/;
const label = (start: Start) => `${start.via} (${start.file})`;
const unstated = 'nothing says which port the program listens on';
const listed = (settings: readonly PortSetting[]) =>
  settings
    .map((item) => `${item.name}${item.default === undefined ? '' : `=${item.default}`}`)
    .join(', ');

/** A question with one numbered choice per candidate and a way to take none. */
function oneOf(
  kind: AddQuestion['kind'],
  message: string,
  labels: readonly string[],
  skip: string,
): AddQuestion {
  const numbered = labels.map((text, index) => ({ value: String(index + 1), label: text }));
  return { kind, message, choices: [{ value: 'skip', label: skip }, ...numbered], default: 'skip' };
}

/** The way to start it: by what the project declares most (a Dockerfile, then the language), or what `run` says. */
async function pickStart(
  starts: readonly Start[],
  options: AddOptions,
): Promise<Start | undefined> {
  const images = starts.filter((start) => start.via === 'Dockerfile');
  const local = starts.filter((start) => !['Dockerfile', 'Compose'].includes(start.via));
  const wanted =
    options.run === 'local'
      ? local
      : options.run === 'container'
        ? images
        : images.length
          ? images
          : local;
  if (wanted.length <= 1 || wanted === local) return wanted[0];
  if (options.yes === true) {
    const list = wanted.map((start, index) => `  [${index + 1}] ${start.file}`).join('\n');
    throw answerRequired(
      `Several Dockerfiles, and none is chosen by its name:\n${list}\nRun tinfra add without --yes to pick one`,
    );
  }
  const answer = await pose(
    options,
    oneOf(
      'dockerfile',
      'Which Dockerfile should Tinfra build?',
      wanted.map((start) => start.file),
      'Do not add this project',
    ),
  );
  return wanted[Number(answer) - 1];
}

async function containerPort(start: Start, facts: Facts, options: AddOptions): Promise<AddPort> {
  const found = new Set([
    ...(start.exposes ?? []),
    ...facts.portSettings.flatMap((item) => (item.default === undefined ? [] : [item.default])),
  ]);
  const [only] = [...found];
  if (only !== undefined && found.size === 1) return { kind: 'container', port: only };
  if (found.size === 0) return { kind: 'none', why: unstated };
  const ports = [...found].toSorted((a, b) => a - b);
  if (options.yes === true)
    return {
      kind: 'none',
      why: `several ports are candidates (${ports.join(', ')}) and none is chosen for you`,
    };
  const choices = [
    { value: 'skip', label: 'Do not publish a port' },
    ...ports.map((port) => ({ value: String(port), label: `${port}/tcp` })),
  ];
  const answer = await pose(options, {
    kind: 'container-port',
    message: 'Which port does the container listen on?',
    choices,
    default: 'skip',
  });
  return answer === 'skip'
    ? { kind: 'none', why: 'no port was chosen' }
    : { kind: 'container', port: Number(answer) };
}

async function selectProcessPort(settings: readonly PortSetting[], options: AddOptions) {
  const [only] = settings;
  if (settings.length <= 1) return only;
  if (options.yes === true) return undefined;
  const answer = await pose(
    options,
    oneOf(
      'process-port',
      'Which setting controls the server’s port?',
      settings.map((item) => `${listed([item])} (${item.file})`),
      'Keep the app’s settings',
    ),
  );
  return settings[Number(answer) - 1];
}

async function processPort(start: Start, facts: Facts, options: AddOptions): Promise<AddPort> {
  const settings = facts.portSettings;
  if (start.fixesPort === true)
    return {
      kind: 'none',
      why: 'the start script sets the port itself, so a given port is ignored',
    };
  const selected = await selectProcessPort(settings, options);
  if (selected === undefined || !envName.test(selected.name))
    return {
      kind: 'none',
      why:
        settings.length > 1
          ? `no server port chosen from ${listed(settings)}`
          : 'nothing says how the server takes its port',
    };
  const use =
    options.yes === true ||
    settings.length > 1 ||
    (await approve(options, { kind: 'use-port', message: 'Port' }, false, [
      `Pick a free port (${selected.name})`,
      'Keep app settings',
    ]));
  return use
    ? { kind: 'env', name: selected.name }
    : { kind: 'none', why: 'using the app’s settings' };
}

/** What to say of a project with nothing to run. */
function unrunnable(kind: Kind, facts: Facts): AddDecision {
  // A Dockerfile without CMD is no start, but hiding it would hide what has to be defined.
  if (kind === 'unknown' && facts.found.some(isDockerfile))
    return {
      chosen: 'container',
      alternatives: [],
      port: { kind: 'none', why: unstated },
      confidence: 'low',
      why: 'Dockerfile',
    };
  const what =
    kind === 'unknown' ? 'recognizes nothing it can start' : `is a ${kind}, not a runnable service`;
  return {
    chosen: 'none',
    alternatives: [],
    port: { kind: 'none', why: what },
    confidence: 'low',
    why: `The project ${what}`,
  };
}

/** Decides how to start the project from its facts; asks only when the facts leave a real choice. */
export async function choose(facts: Facts, options: AddOptions): Promise<AddDecision> {
  const { kind } = facts.classification;
  if (kind !== 'service') return unrunnable(kind, facts);
  const start = await pickStart(facts.starts, options);
  if (start === undefined)
    return {
      chosen: 'none',
      alternatives: facts.starts,
      port: { kind: 'none', why: 'no start' },
      confidence: 'low',
      why: 'No way to start it matches' + (options.run ? ` --run=${options.run}` : ''),
    };
  const alternatives = facts.starts.filter((other) => other !== start);
  options.onEvent?.({ type: 'start', start, alternatives });
  const container = start.via === 'Dockerfile';
  const port = container
    ? await containerPort(start, facts, options)
    : await processPort(start, facts, options);
  const confidence = port.kind === 'none' ? 'low' : alternatives.length === 0 ? 'high' : 'medium';
  return {
    chosen: container ? 'container' : 'process',
    start,
    alternatives,
    port,
    confidence,
    why: label(start),
  };
}
