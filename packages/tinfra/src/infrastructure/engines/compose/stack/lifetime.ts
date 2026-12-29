import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Effect, Exit, Result, Scope } from 'effect';
import { currentOwner, formatOwner } from '../../../../runtime/resources/containers';
import type { Topology } from '../../../../sources/compose/topology';
import { argumentsFor, command, override, portNumber } from './cli';
import { composeReaper } from './reaper';

export interface Running {
  readonly files: readonly string[];
  readonly project: string;
  readonly scope: Scope.Closeable;
  readonly cleanupError: () => unknown;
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
  error?: unknown;
}

function cleanup(path: string, project: string, topology: Topology, state: Cleanup) {
  return attempt(async () => {
    const result = await Effect.runPromise(
      Effect.result(
        state.started
          ? command(
              argumentsFor(project, state.files, ['down', '-v', '--remove-orphans']),
              topology,
            )
          : Effect.succeed(''),
      ),
    );
    await rm(path, { recursive: true, force: true });
    if (Result.isFailure(result)) throw result.failure;
  }).pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        state.error = error;
      }),
    ),
  );
}

export async function start(
  topology: Topology,
  session: string,
  signal: AbortSignal,
): Promise<Running> {
  const scope = await Effect.runPromise(Scope.make());
  const project = `tinfra-${session.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`;
  const state: Cleanup = { files: [], started: false };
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
    return { files: state.files, project, scope, cleanupError: () => state.error };
  }).pipe(Effect.provideService(Scope.Scope, scope));
  try {
    return await run(program, signal);
  } catch (error) {
    await Effect.runPromise(Scope.close(scope, Exit.void));
    if (state.error) throw state.error;
    throw error;
  }
}

export async function stop(running: Running): Promise<void> {
  await Effect.runPromise(Scope.close(running.scope, Exit.void));
  const error = running.cleanupError();
  if (error) throw error;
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
