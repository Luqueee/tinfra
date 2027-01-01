import { TinfraError } from 'tinfra';
import type { AcquireContext, Lease, Provider } from 'tinfra/adapters';
import { combineFailures } from '../port';
import type {
  WorkspaceConfig,
  WorkspaceConnection,
  WorkspaceFactory,
  WorkspaceInstance,
  WorkspaceRuntime,
} from '../port';
import { defaultTimeoutMs, waitForOrigin } from './readiness';

type Outputs = { url: string };
interface Shared<Spec> {
  readonly connection: Promise<WorkspaceConnection<Spec>>;
  references: number;
}
interface Pool<Spec> {
  reserve(session: string, signal: AbortSignal): Shared<Spec>;
  unreserve(session: string, shared: Shared<Spec>): Promise<void>;
}

const message = 'Workspace operation and cleanup failed';

/** One connection per session, opened by the first workspace and closed after the last one. */
function createPool<Spec>(runtime: WorkspaceRuntime<Spec>): Pool<Spec> {
  const sessions = new Map<string, Shared<Spec>>();
  return {
    reserve(session, signal) {
      let shared = sessions.get(session);
      if (!shared) {
        const entry: Shared<Spec> = {
          connection: Promise.resolve().then(() => {
            if (entry.references === 1) signal.throwIfAborted();
            return runtime.connect();
          }),
          references: 0,
        };
        shared = entry;
        sessions.set(session, entry);
      }
      shared.references++;
      return shared;
    },
    async unreserve(session, shared) {
      if (--shared.references !== 0) return;
      sessions.delete(session);
      const connection = await shared.connection.catch(() => undefined);
      if (connection) await connection.close();
    },
  };
}

/** A reserved share of a session's connection. */
interface Held<Spec> {
  readonly pool: Pool<Spec>;
  readonly session: string;
  readonly shared: Shared<Spec>;
}

/** Releases the workspace, then the connection; both are attempted and both failures reported. */
async function drop<Spec>(
  { pool, session, shared }: Held<Spec>,
  instance: WorkspaceInstance,
): Promise<void> {
  let error: unknown;
  let failed = false;
  try {
    await instance.release();
  } catch (cause) {
    failed = true;
    error = cause;
  }
  try {
    await pool.unreserve(session, shared);
  } catch (cause) {
    if (failed) throw combineFailures(error, cause, message);
    throw cause;
  }
  if (failed) throw error;
}

/** Gives back whatever `start` had taken before it failed, keeping the original failure first. */
async function abandon<Spec>(
  held: Held<Spec>,
  instance: WorkspaceInstance | undefined,
  error: unknown,
): Promise<never> {
  const cleanup = instance ? drop(held, instance) : held.pool.unreserve(held.session, held.shared);
  await cleanup.catch((failure: unknown) => {
    throw combineFailures(error, failure, message);
  });
  throw error;
}

async function start<Spec>(
  pool: Pool<Spec>,
  spec: Spec,
  { signal, session }: AcquireContext,
): Promise<{ held: Held<Spec>; instance: WorkspaceInstance }> {
  const held = { pool, session, shared: pool.reserve(session, signal) };
  let instance: WorkspaceInstance | undefined;
  try {
    const connection = await held.shared.connection;
    signal.throwIfAborted();
    instance = await connection.acquire(spec, { signal });
    void instance.failed?.catch(() => {});
    signal.throwIfAborted();
    return { held, instance };
  } catch (error) {
    return await abandon(held, instance, error);
  }
}

function lease(
  release: () => Promise<void>,
  instance: WorkspaceInstance,
  waitFor: (signal: AbortSignal) => Promise<string>,
): Lease<Outputs> {
  const outputs: Outputs = { url: '' };
  const stop = new AbortController();
  let releasing: Promise<void> | undefined;
  let failure: { readonly error: unknown } | undefined;
  void instance.failed?.catch((error: unknown) => {
    failure = { error };
  });
  return {
    outputs,
    ...(instance.failed && { failed: instance.failed }),
    async ready({ signal }) {
      const url = await waitFor(AbortSignal.any([signal, stop.signal]));
      if (failure) throw failure.error;
      outputs.url = url;
    },
    release() {
      stop.abort();
      return (releasing ??= release());
    },
  };
}

function checkPath(path: string): void {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\'))
    throw new Error('Invalid readiness path');
}

/**
 * Hosts HTTP services in the workspaces of one runtime.
 *
 * Tinfra opens one connection per session, shares it between that session's workspaces and closes
 * it after the last release. Each workspace publishes `url` once its `readyPath` answers 2xx.
 *
 * @param runtime - Where the workspaces run; bring your own to add another environment.
 * @returns A factory whose results bind like any other resource.
 * @example
 * ```ts
 * const sandbox = workspaces(nestlet({ host }));
 * export default tinfra.bind('api', sandbox({ imageId: 'http', argv: ['/app'], guestTcpPort: 8080 }, { readyPath: '/health' }));
 * ```
 */
export function workspaces<Spec>(runtime: WorkspaceRuntime<Spec>): WorkspaceFactory<Spec> {
  const pool = createPool(runtime);
  const provider: Provider<WorkspaceConfig<Spec>, Outputs> = {
    kind: `workspace:${runtime.kind}`,
    ownership: 'owned',
    outputs: ['url'],
    async acquire(config, _inputs, context) {
      context.signal.throwIfAborted();
      checkPath(config.readyPath);
      const { held, instance } = await start(pool, config.spec, context);
      return lease(
        () => drop(held, instance),
        instance,
        (signal) => waitForOrigin(instance, config.readyPath, config.startupTimeoutMs, signal),
      );
    },
  };
  return (spec, options = {}) => {
    if ('timeoutMs' in options)
      throw new TinfraError('invalid_options', 'Use startupTimeoutMs for workspace startup');
    const { startupTimeoutMs = defaultTimeoutMs } = options;
    return {
      kind: provider.kind,
      provider,
      config: { spec, readyPath: options.readyPath ?? '/', startupTimeoutMs },
      inputs: {},
      endpoints: { url: { protocol: 'http' } },
      startupTimeoutMs,
    };
  };
}
