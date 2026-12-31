import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Effect, Exit, Result, Scope } from 'effect';
import { combineFailures } from '../../../../runtime/resources';
import { currentOwner, formatOwner, stopAndRemove } from '../../../../runtime/resources/containers';
import type { Topology } from '../../../../sources/compose/topology';
import { argumentsFor, command, override, portNumber } from './cli';
import { composeReaper } from './reaper';

export interface Running {
  readonly files: readonly string[];
  readonly project: string;
  readonly scope: Scope.Closeable;
  readonly state: Cleanup;
}

function attempt<A>(operation: () => Promise<A>) {
  return Effect.tryPromise({ try: operation, catch: (error) => error });
}

async function run<A, E>(effect: Effect.Effect<A, E>, signal?: AbortSignal): Promise<A> {
  const result = await Effect.runPromise(Effect.result(effect), signal ? { signal } : undefined);
  if (Result.isFailure(result)) throw result.failure;
  return result.success;
}

interface Cleanup {
  files: string[];
  started: boolean;
  /** The deadline of an ordinary release; without it the stack is removed with no grace. */
  release?: AbortSignal;
  /** What could not be removed. */
  readonly failures: unknown[];
}

/** Stops in dependency order with the grace each service declares, then removes the project. */
async function remove(project: string, topology: Topology, state: Cleanup): Promise<void> {
  const compose = (args: string[], signal?: AbortSignal) =>
    run(command(argumentsFor(project, state.files, args), topology), signal);
  const down = () => compose(['down', '-v', '--remove-orphans', '-t', '0']);
  if (!state.release) await down();
  else
    await stopAndRemove(
      { stop: (signal) => compose(['stop'], signal), remove: down },
      state.release,
    );
}

/** Removes the stack and then its files; each failure is kept, whatever its value. */
function cleanup(path: string, project: string, topology: Topology, state: Cleanup) {
  const failed = (operation: () => Promise<unknown>) =>
    attempt(operation).pipe(
      Effect.catch((error) => Effect.sync(() => void state.failures.push(error))),
    );
  return Effect.gen(function* () {
    if (state.started) yield* failed(() => remove(project, topology, state));
    yield* failed(() => rm(path, { recursive: true, force: true }));
  });
}

export async function start(
  topology: Topology,
  session: string,
  signal: AbortSignal,
): Promise<Running> {
  const scope = await Effect.runPromise(Scope.make());
  const project = `tinfra-${session.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`;
  const state: Cleanup = { files: [], started: false, failures: [] };
  const program = Effect.gen(function* () {
    const dir = yield* Effect.acquireRelease(
      attempt(() => mkdtemp(join(tmpdir(), 'tinfra-compose-'))),
      (path) => cleanup(path, project, topology, state),
    );
    state.files = topology.files.map((_, index) => join(dir, `${index}.yaml`));
    for (const [index, file] of topology.files.entries()) {
      const target = state.files[index];
      if (target) yield* attempt(() => writeFile(target, file.text));
    }
    const extra = join(dir, 'override.yaml');
    const reaper = yield* attempt(() => composeReaper(topology));
    const owner = formatOwner(yield* attempt(currentOwner));
    yield* attempt(() => writeFile(extra, override(topology, { session, owner, reaper })));
    state.files.push(extra);
    state.started = true;
    yield* command(
      argumentsFor(project, state.files, ['up', '-d', '--wait', '--quiet-pull']),
      topology,
    );
    return { files: state.files, project, scope, state };
  }).pipe(Effect.provideService(Scope.Scope, scope));
  try {
    return await run(program, signal);
  } catch (error) {
    await Effect.runPromise(Scope.close(scope, Exit.void));
    const failure: unknown = signal.aborted ? signal.reason : error;
    throw combineFailures([failure, ...state.failures]);
  }
}

/** Stops the stack; without `signal`, or once it aborts, with no grace. */
export async function stop(running: Running, signal?: AbortSignal): Promise<void> {
  if (signal) running.state.release = signal;
  await Effect.runPromise(Scope.close(running.scope, Exit.void));
  const { failures } = running.state;
  if (failures.length > 0) throw combineFailures(failures, 'Failed removing the Compose stack');
}

export async function outputs(
  topology: Topology,
  running: Running,
  service: string,
  signal: AbortSignal,
): Promise<Record<string, string>> {
  const result: Record<string, string> = { host: '127.0.0.1' };
  for (const port of topology.services[service]?.ports ?? []) {
    const value = await run(
      command(
        argumentsFor(running.project, running.files, ['port', service, String(port)]),
        topology,
      ),
      signal,
    );
    const published = portNumber(value, service, port);
    result[`port${port}`] = published;
    result.port ??= published;
  }
  return result;
}
