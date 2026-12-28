import { randomUUID } from 'node:crypto';
import type { ContainerPlugin, ContainerRuntime } from '../../../runtime/resources/containers';
import { createApiRuntime } from './api';
import { createCliRuntime } from './cli';
import type { DockerOptions } from './model';
import { dockerSocket, processLabel, startReaper } from './reaper';

function transport(options: DockerOptions): ContainerRuntime {
  const via: string | undefined = options.via; // widened: JavaScript callers can pass anything
  if (options.via === 'api') return createApiRuntime(options.connection);
  if (options.via === undefined || options.via === 'cli')
    return createCliRuntime(options.binary === undefined ? {} : { binary: options.binary });
  throw new Error(`Unsupported docker transport: ${String(via)}`);
}

/**
 * The container platform capability backed by Docker.
 *
 * Register it with `tinfra.use(docker())`, or pass it as `capabilities.containers` to `withSession`.
 * Nothing is loaded or contacted until the first container is started.
 *
 * @param options - How to talk to Docker: `via: 'cli'` (default) runs the `docker` binary and uses
 * your `docker login` credentials; `via: 'api'` uses the Engine API and loads `dockerode` on use.
 * `reaper: false` turns off the reaper described below.
 * @returns A {@link ContainerPlugin}: a container runtime that `tinfra.use` recognizes.
 * @throws If `via` names a transport that does not exist. The first container start rejects if the
 * reaper cannot start, usually because the Docker socket cannot be mounted.
 * @remarks The first container start also starts a small reaper container (`testcontainers/ryuk`,
 * with the Docker socket mounted) and registers this process with it. If the process ends for any
 * reason, `kill -9` included, the reaper removes every container this engine started, within
 * seconds. Use `reaper: false` where the socket cannot be mounted: only a clean exit then
 * releases the containers.
 * @example
 * ```ts
 * const t = tinfra.use(docker());                                   // CLI, no extra dependency
 * const viaApi = tinfra.use(docker({ via: 'api', connection: { socketPath: '/var/run/docker.sock' } }));
 * ```
 */
export function docker(options: DockerOptions = {}): ContainerPlugin {
  const runtime = transport(options);
  const id = randomUUID();
  let reaper: Promise<void> | undefined;
  function guard(): Promise<void> {
    reaper ??= (async () =>
      startReaper(runtime, {
        socket: dockerSocket(options.via === 'api' ? options.connection : undefined),
        process: id,
        signal: AbortSignal.timeout(60_000),
      }))().catch((cause: unknown) => {
      reaper = undefined;
      throw new Error(
        'Could not start the container reaper; pass docker({ reaper: false }) to skip it',
        {
          cause,
        },
      );
    });
    return reaper;
  }
  return {
    capability: 'containers',
    async run(spec, abort) {
      if (options.reaper === false) return runtime.run(spec, abort);
      await guard();
      return runtime.run({ ...spec, labels: { ...spec.labels, [processLabel]: id } }, abort);
    },
    build: (spec, abort) => runtime.build(spec, abort),
    list: (key) => runtime.list(key),
    removeAll: (ids, abort) => runtime.removeAll(ids, abort),
    listByLabel: (label) => runtime.listByLabel(label),
  };
}
