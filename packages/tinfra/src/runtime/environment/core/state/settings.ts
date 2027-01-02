import { TinfraError } from '../../../errors';
import { checkTimerMs, defaultCleanupTimeoutMs, maxTimerMs } from '../../../resources';
import type { Declared } from '../../../resources';
import type { Entry, ResourceEntry, State } from './entries';

export type Settings = Pick<
  ResourceEntry,
  | 'startupTimeoutMs'
  | 'isolate'
  | 'fresh'
  | 'keep'
  | 'expect'
  | 'source'
  | 'openapi'
  | 'transform'
  | 'limits'
>;

/** Refuses the former name of `startupTimeoutMs`, which plain JavaScript can still write. */
export function checkRenamed(options?: Settings) {
  if (options && Reflect.get(options, 'timeoutMs') !== undefined)
    throw new TinfraError(
      'invalid_binding',
      'The binding option `timeoutMs` is now `startupTimeoutMs`',
    );
}

/** The options that only mean something for a source. */
function checkEmission(options?: Settings) {
  if (options?.openapi !== undefined && options.source === undefined)
    throw new TinfraError('invalid_binding', 'OpenAPI output requires a source');
  if (options?.transform !== undefined && (options.source?.kind ?? 'web') === 'web')
    throw new TinfraError('invalid_binding', '`transform` requires a source of an HTTP contract');
}

export function checkSource(options?: Settings) {
  checkEmission(options);
  if (options?.fresh !== undefined && options.isolate !== undefined)
    throw new TinfraError(
      'invalid_binding',
      '`fresh` and `isolate` are alternatives: choose a new instance or a private copy',
    );
  if (options?.keep !== undefined && options.isolate === undefined)
    throw new TinfraError(
      'invalid_binding',
      '`keep` needs `isolate`: only a private copy can be kept',
    );
}

export type OwnSettings = Pick<
  Settings,
  'startupTimeoutMs' | 'isolate' | 'fresh' | 'keep' | 'expect'
>;

function scopeSettings(options?: Settings): Pick<Settings, 'isolate' | 'fresh' | 'keep'> {
  return {
    ...(options?.isolate === undefined ? {} : { isolate: options.isolate }),
    ...(options?.fresh === undefined ? {} : { fresh: options.fresh }),
    ...(options?.keep === undefined ? {} : { keep: options.keep }),
  };
}

/** What the resource itself carries: the part of the binding options the runtime reads. */
export function ownSettings(options?: Settings): OwnSettings {
  return {
    ...(options?.startupTimeoutMs === undefined
      ? {}
      : { startupTimeoutMs: options.startupTimeoutMs }),
    ...(options?.expect === undefined ? {} : { expect: options.expect }),
    ...scopeSettings(options),
  };
}

export function settings(options?: Settings): Settings {
  return {
    ...ownSettings(options),
    ...(options?.source === undefined ? {} : { source: options.source }),
    ...(options?.openapi === undefined ? {} : { openapi: options.openapi }),
    ...(options?.transform === undefined ? {} : { transform: options.transform }),
    ...(options?.limits === undefined ? {} : { limits: options.limits }),
  };
}

export function keepClient(
  entry: ResourceEntry,
): Pick<ResourceEntry, 'clients' | 'clientScope' | 'inherited'> & Settings {
  return {
    ...(entry.inherited ? { inherited: entry.inherited } : {}),
    ...(entry.clients ? { clients: entry.clients } : {}),
    ...(entry.clientScope ? { clientScope: entry.clientScope } : {}),
    ...settings(entry),
  };
}

/**
 * The same state without `isolate`, to read the shared resource as introspection does: a template
 * and its migration would be wasted work.
 */
export function withoutIsolation(state: State): State {
  const entries = [...state.entries].map(([name, entry]): [string, Entry] => {
    if (entry.kind !== 'resource' || entry.isolate === undefined) return [name, entry];
    const { isolate: _isolate, ...shared } = entry;
    return [name, shared];
  });
  return { ...state, entries: new Map(entries) };
}

/** Retains project output configuration when creating an immutable derived project. */
export function inheritOutput<T extends object>(project: object, derived: T): T {
  if ('output' in project) Object.assign(derived, { output: project.output });
  return derived;
}

export function configuredOutput(project: object): string | undefined {
  const output = 'output' in project ? project.output : undefined;
  if (output !== undefined && typeof output !== 'string')
    throw new TypeError('Config output must be a project-relative directory path');
  return output;
}

/** Resolves the output selected for clients of this session. */
export function sessionState(state: State, project: object): State {
  const output = configuredOutput(project);
  const outputProject = process.env['TINFRA_OUTPUT_PROJECT'];
  const override = outputProject === undefined ? undefined : process.env['TINFRA_OUTPUT_ROOT'];
  if (outputProject !== undefined && override === undefined)
    throw new TypeError('Missing test output root');
  return {
    ...state,
    outputRoot: override ?? output ?? '.tinfra',
    ...(outputProject === undefined ? {} : { outputProject }),
  };
}

/** How much later than the cleanup deadline a runner may stop the hook that cleans up. */
const runnerMarginMs = 5_000;

/** `state` with the settings of `Tinfra.configure`, checked before anything is acquired. */
export function configure(
  state: State,
  changes: Pick<State, 'cleanupTimeoutMs' | 'limits'>,
): State {
  const { cleanupTimeoutMs, limits } = changes;
  const limited = limits === undefined ? state : { ...state, limits };
  if (cleanupTimeoutMs === undefined) return limited;
  checkTimerMs(cleanupTimeoutMs, 'cleanupTimeoutMs', maxTimerMs - runnerMarginMs);
  return { ...limited, cleanupTimeoutMs };
}

/** The timeout of the runner's `afterAll`, so that the failure of Tinfra arrives before it. */
export const hookTimeoutMs = (state: State): number =>
  (state.cleanupTimeoutMs ?? defaultCleanupTimeoutMs) + runnerMarginMs;

/** The operations that the clients of a binding know, and how to read those of generated code. */
function operationsOf(
  { outputRoot = '.tinfra', outputProject }: State,
  binding: string,
  entry: ResourceEntry,
): Pick<Declared, 'operations' | 'generated'> {
  const context = {
    binding,
    outputRoot,
    ...(outputProject === undefined ? {} : { outputProject }),
  };
  const stated = (entry.clients ?? []).map(({ operations }) => operations);
  return {
    operations: stated.flatMap((one) => (typeof one === 'object' ? one : [])),
    generated: stated.flatMap((one) => (typeof one === 'function' ? [() => one(context)] : [])),
  };
}

/** What the project and the declaration say about automated effects, if they say anything. */
export function declarationOf(
  state: State,
  binding: string,
  entry: ResourceEntry,
): Declared | undefined {
  const { limits: project } = state;
  const { limits, inherited } = entry;
  const faults = entry.allow?.faults;
  if (!project && !limits && !inherited && !faults) return undefined;
  // Without a grant nothing reads the operations, so no generated code is loaded for them.
  return {
    project,
    limits,
    inherited,
    faults,
    ...(faults ? operationsOf(state, binding, entry) : {}),
  };
}
