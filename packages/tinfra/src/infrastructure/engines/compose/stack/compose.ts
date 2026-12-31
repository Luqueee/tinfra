import { combineFailures } from '../../../../runtime/resources';
import type { AcquireContext, Lease, Resource } from '../../../../runtime/resources';
import type { ServiceTopology, Topology } from '../../../../sources/compose/topology';
import { outputs, start, stop } from './lifetime';
import type { Running } from './lifetime';
import { ready } from './readiness';

type Sessions = Map<string, { count: number; running: Promise<Running> }>;

async function releaseAfterFailure(release: () => Promise<void>, error: unknown) {
  try {
    await release();
  } catch (cleanupError) {
    if (!Object.is(cleanupError, error)) throw combineFailures([error, cleanupError]);
  }
}

async function acquire(
  topology: Topology,
  service: ServiceTopology,
  sessions: Sessions,
  context: AcquireContext,
): Promise<Lease<Record<string, string>>> {
  let state = sessions.get(context.session);
  if (!state) {
    state = { count: 0, running: start(topology, context.session, context.signal) };
    sessions.set(context.session, state);
  }
  state.count++;
  const shared = state;
  let released = false;
  const release = async (signal?: AbortSignal) => {
    if (released) return;
    released = true;
    if (--shared.count === 0) {
      sessions.delete(context.session);
      const running = await shared.running;
      await stop(running, signal);
    }
  };
  try {
    const running = await shared.running;
    const values = await outputs(topology, running, service.name, context.signal);
    return {
      outputs: values,
      ready: ({ signal }) => ready(service, values, signal),
      release: ({ signal }) => release(signal),
    };
  } catch (error) {
    await releaseAfterFailure(release, error);
    throw error;
  }
}

/** Creates one owned resource per service, sharing a stack per session.
 * @param topology - The validated Compose topology.
 * @returns Resources keyed by service name.
 */
export function composeStack(topology: Topology): Readonly<Record<string, Resource>> {
  const sessions: Sessions = new Map();
  return Object.fromEntries(
    Object.values(topology.services).map((service) => {
      const names = [
        'host',
        ...(service.ports.length ? ['port', ...service.ports.map((port) => `port${port}`)] : []),
      ];
      const resource: Resource = {
        kind: 'compose.service',
        config: {},
        inputs: {},
        provider: {
          kind: 'compose.service',
          ownership: 'owned',
          outputs: names,
          acquire: (_config, _inputs, context) => acquire(topology, service, sessions, context),
        },
      };
      return [service.name, resource];
    }),
  );
}
