import { endpointOrigin } from '../port';
import type { WorkspaceConnection, WorkspaceRuntime } from '../port';

/** One check of the workspace runtime contract; run it from any test framework. */
export interface WorkspaceConformanceCheck {
  readonly name: string;
  run(): Promise<void>;
}

/** What the runtime needs to start a workspace that stays up until released. */
export interface WorkspaceConformanceOptions<Spec> {
  readonly spec: Spec;
}

function signal(): AbortSignal {
  return new AbortController().signal;
}

async function withConnection<Spec>(
  runtime: WorkspaceRuntime<Spec>,
  use: (connection: WorkspaceConnection<Spec>) => Promise<void>,
): Promise<void> {
  const connection = await runtime.connect();
  try {
    await use(connection);
  } finally {
    await connection.close();
  }
}

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function endpoints<Spec>(
  runtime: WorkspaceRuntime<Spec>,
  { spec }: WorkspaceConformanceOptions<Spec>,
): readonly WorkspaceConformanceCheck[] {
  return [
    {
      name: 'serves an endpoint Tinfra accepts and releases the workspace',
      run: () =>
        withConnection(runtime, async (connection) => {
          const instance = await connection.acquire(spec, { signal: signal() });
          try {
            endpointOrigin(await instance.ready({ signal: signal() }));
          } finally {
            await instance.release();
          }
        }),
    },
    {
      name: 'gives concurrent workspaces of one connection distinct endpoints',
      run: () =>
        withConnection(runtime, async (connection) => {
          const [first, second] = await Promise.all([
            connection.acquire(spec, { signal: signal() }),
            connection.acquire(spec, { signal: signal() }),
          ]);
          try {
            const [one, two] = await Promise.all([
              first.ready({ signal: signal() }),
              second.ready({ signal: signal() }),
            ]);
            check(one.url !== two.url, 'Concurrent workspaces share an endpoint');
          } finally {
            await Promise.all([first.release(), second.release()]);
          }
        }),
    },
  ];
}

/**
 * The checks every {@link WorkspaceRuntime} must pass; a runtime is accepted when it does.
 *
 * @param runtime - The runtime under test, connected to a real or faithful environment.
 * @param options - A specification that starts a long-running workspace.
 * @returns Checks to register with the test framework you use.
 * @example
 * ```ts
 * for (const check of runWorkspaceRuntimeConformance(runtime, { spec }))
 *   it(check.name, () => check.run());
 * ```
 */
export function runWorkspaceRuntimeConformance<Spec>(
  runtime: WorkspaceRuntime<Spec>,
  options: WorkspaceConformanceOptions<Spec>,
): readonly WorkspaceConformanceCheck[] {
  return [
    ...endpoints(runtime, options),
    {
      name: 'refuses to acquire once cancelled',
      run: () =>
        withConnection(runtime, async (connection) => {
          const aborted = connection.acquire(options.spec, { signal: AbortSignal.abort() });
          const outcome = await aborted.then(
            (instance) => instance,
            () => undefined,
          );
          await outcome?.release();
          check(outcome === undefined, 'A cancelled acquisition must reject');
        }),
    },
    {
      name: 'closes a connection twice without failing',
      async run() {
        const connection = await runtime.connect();
        await connection.close();
        await connection.close();
      },
    },
  ];
}
