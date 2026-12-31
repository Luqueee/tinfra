import { randomUUID } from 'node:crypto';
import { resolve as resolvePath } from 'node:path';
import type {
  BuildOptions,
  BuildSpec,
  ContainerRuntime,
  ContainerSpec,
  RunningContainer,
} from '../../../../runtime/resources/containers';
import {
  failStart,
  imageTag,
  splitMounts,
  stopAndRemove,
  stopSeconds,
  validateHostPorts,
} from '../../../../runtime/resources/containers';
import {
  buildWithClient,
  removeByApi,
  startedSince,
  stateByApi,
  stopByApi,
} from '../../engine-api';
import type { GenericContainer, StartedTestContainer } from 'testcontainers';
import type { TestcontainersLibrary } from './model';
import { loopbackContainer } from './adapter';
import { demux } from './streams';

async function find(lib: TestcontainersLibrary, label: string) {
  const { dockerode } = (await lib.getContainerRuntimeClient()).container;
  const found = await dockerode.listContainers({ all: true, filters: { label: [label] } });
  return { dockerode, ids: found.map((item) => item.Id) };
}

async function removeRun(lib: TestcontainersLibrary, run: string): Promise<void> {
  const { dockerode, ids } = await find(lib, `${run}=1`);
  await Promise.all(ids.map((id) => removeByApi(dockerode.getContainer(id))));
}

/** Rejects with the signal reason as soon as it aborts, without abandoning `work`. */
function raced<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

async function inspect(lib: TestcontainersLibrary, id: string, signal: AbortSignal) {
  signal.throwIfAborted();
  try {
    const { dockerode } = (await lib.getContainerRuntimeClient()).container;
    return await stateByApi(dockerode.getContainer(id));
  } catch (cause) {
    throw new Error('Testcontainers inspect failed', { cause });
  }
}

async function logs(lib: TestcontainersLibrary, id: string, sinceStart = false) {
  try {
    const client = await lib.getContainerRuntimeClient();
    const container = client.container.dockerode.getContainer(id);
    const since = sinceStart ? { since: await startedSince(container) } : {};
    const output = await container.logs({ stdout: true, stderr: true, follow: false, ...since });
    return demux(output).combined;
  } catch (cause) {
    throw new Error('Testcontainers logs failed', { cause });
  }
}

function running(
  lib: TestcontainersLibrary,
  started: StartedTestContainer,
  spec: ContainerSpec,
  run: string,
): RunningContainer {
  const seconds = stopSeconds(spec.stopTimeoutMs);
  const stop = async (signal: AbortSignal) => {
    const { dockerode } = (await lib.getContainerRuntimeClient()).container;
    await stopByApi(dockerode.getContainer(started.getId()), seconds, signal);
  };
  return {
    id: started.getId(),
    host: '127.0.0.1',
    ports: Object.fromEntries(spec.ports.map((port) => [port, started.getMappedPort(port)])),
    async exec(command, { signal }) {
      signal.throwIfAborted();
      try {
        const { exitCode, stdout } = await raced(started.exec([...command]), signal);
        signal.throwIfAborted();
        return { exitCode, stdout };
      } catch (cause) {
        if (signal.aborted) throw signal.reason;
        throw new Error('Testcontainers exec failed', { cause });
      }
    },
    logs: (options) => logs(lib, started.getId(), options?.sinceStart),
    inspect: ({ signal }) => inspect(lib, started.getId(), signal),
    async remove({ signal }) {
      try {
        await stopAndRemove({ stop, remove: () => removeRun(lib, run) }, signal);
      } catch (cause) {
        throw new Error('Testcontainers remove failed', { cause });
      }
    },
  };
}

/** Mounts, network and capabilities: the options of `ContainerSpec` that only shape the sandbox. */
function mountAndRestrict(container: GenericContainer, spec: ContainerSpec): void {
  const { binds } = splitMounts(spec);
  if (binds.length > 0)
    container.withBindMounts(
      binds.map(({ source, target, readOnly }) => ({
        source,
        target,
        mode: readOnly ? ('ro' as const) : ('rw' as const),
      })),
    );
  if (spec.network) container.withNetworkMode(spec.network);
  if (spec.capAdd) container.withAddedCapabilities(...spec.capAdd);
  if (spec.capDrop) container.withDroppedCapabilities(...spec.capDrop);
}

async function start(
  lib: TestcontainersLibrary,
  spec: ContainerSpec,
  signal: AbortSignal,
): Promise<RunningContainer> {
  signal.throwIfAborted();
  validateHostPorts(spec);
  const run = `tinfra.engine.run.${randomUUID()}`;
  const ports = spec.ports.map((container) => {
    const host = spec.hostPorts?.[container];
    return host === undefined ? container : { container, host };
  });
  const container = loopbackContainer(lib, spec)
    .withLabels({ ...spec.labels, [run]: '1' })
    .withEnvironment({ ...spec.env })
    .withExposedPorts(...ports);
  container.withPullPolicy(
    spec.pull === 'always'
      ? lib.PullPolicy.alwaysPull()
      : spec.pull === 'never'
        ? lib.PullPolicy.neverPull()
        : lib.PullPolicy.defaultPolicy(),
  );
  if (spec.command) container.withCommand([...spec.command]);
  if (spec.autoRemove) container.withAutoRemove(true);
  mountAndRestrict(container, spec);
  const starting = container.start();
  try {
    return running(lib, await raced(starting, signal), spec, run);
  } catch (cause) {
    // Let an in-flight start finish before cleaning, or it could create the container afterwards.
    await starting.then(
      () => undefined,
      () => undefined,
    );
    const pinned = Object.values(spec.hostPorts ?? {});
    const failure: unknown = signal.aborted ? signal.reason : runError(cause, spec, pinned);
    return failStart(failure, () => removeRun(lib, run));
  }
}

function safeCause(cause: unknown, spec: ContainerSpec): Error {
  let message = cause instanceof Error ? cause.message : 'Container start failed';
  for (const value of Object.values(spec.env ?? {})) {
    if (value) message = message.replaceAll(value, '[redacted]');
  }
  return new Error(message);
}

function runError(cause: unknown, spec: ContainerSpec, pinned: number[]): Error {
  const message = pinned.length
    ? `Docker run failed for image ${spec.image} on host port(s) ${pinned.join(', ')}`
    : `Docker run failed for image ${spec.image}`;
  return new Error(message, { cause: safeCause(cause, spec) });
}

async function build(lib: TestcontainersLibrary, spec: BuildSpec, options: BuildOptions) {
  const context = resolvePath(spec.context);
  const tag = imageTag({ ...spec, context });
  const { dockerode } = (await lib.getContainerRuntimeClient()).container;
  // Built under its own name and renamed, so a failed rebuild cannot leave the previous image under `tag`.
  const [repo = '', version = ''] = tag.split(':');
  const attempt = `${repo}:${version}-${randomUUID().slice(0, 8)}`;
  await buildWithClient(dockerode, { ...spec, context }, attempt, options);
  await dockerode.getImage(attempt).tag({ repo, tag: version });
  await dockerode.getImage(attempt).remove();
  return tag;
}

/** Builds the runtime over a loader, so the library is only touched on the first operation. */
export function createRuntime(load: () => Promise<TestcontainersLibrary>): ContainerRuntime {
  return {
    async run(spec, { signal }) {
      validateHostPorts(spec);
      signal.throwIfAborted();
      return start(await load(), spec, signal);
    },
    async build(spec, options) {
      options.signal.throwIfAborted();
      return build(await load(), spec, options);
    },
    async list(key) {
      const { dockerode } = (await (await load()).getContainerRuntimeClient()).container;
      const found = await dockerode.listContainers({ all: true, filters: { label: [key] } });
      return found.map((item) => ({ id: item.Id, value: item.Labels[key] ?? '' }));
    },
    async removeAll(ids, { signal }) {
      signal.throwIfAborted();
      const { dockerode } = (await (await load()).getContainerRuntimeClient()).container;
      await Promise.all(ids.map((id) => removeByApi(dockerode.getContainer(id))));
    },
    async listByLabel({ key, value }) {
      return (await find(await load(), `${key}=${value}`)).ids;
    },
  };
}
