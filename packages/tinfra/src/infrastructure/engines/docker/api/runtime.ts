import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type {
  ContainerRuntime,
  ContainerSpec,
  RunningContainer,
} from '../../../../runtime/resources/containers';
import {
  failStart,
  imageTag,
  stopAndRemove,
  stopSeconds,
  validateHostPorts,
} from '../../../../runtime/resources/containers';
import type { DockerClient } from './client';

function running(
  client: DockerClient,
  id: string,
  ports: Readonly<Record<number, number>>,
  seconds: number,
): RunningContainer {
  return {
    id,
    ports,
    host: '127.0.0.1',
    async exec(command, { signal }) {
      signal.throwIfAborted();
      try {
        return await client.exec(id, command, signal);
      } catch (cause) {
        if (signal.aborted) throw signal.reason;
        throw new Error('Docker exec failed', { cause });
      }
    },
    async logs(options) {
      try {
        return await client.logs(id, options);
      } catch (cause) {
        throw new Error('Docker logs failed', { cause });
      }
    },
    async inspect({ signal }) {
      signal.throwIfAborted();
      try {
        return await client.inspect(id);
      } catch (cause) {
        throw new Error('Docker inspect failed', { cause });
      }
    },
    async remove({ signal }) {
      try {
        await stopAndRemove(
          {
            stop: (cancel) => client.stop(id, seconds, cancel),
            remove: () => client.remove(id),
          },
          signal,
        );
      } catch (cause) {
        throw new Error('Docker remove failed', { cause });
      }
    },
  };
}

async function ensureImage(client: DockerClient, spec: ContainerSpec, signal: AbortSignal) {
  const policy = spec.pull ?? 'missing';
  const exists = policy === 'always' ? false : await client.imageExists(spec.image);
  if (!exists && policy === 'never') throw new Error(`Image ${spec.image} is not present`);
  if (!exists) await client.pull(spec.image, signal);
}

function runFailure(spec: ContainerSpec, cause: unknown): Error {
  const ports = Object.values(spec.hostPorts ?? {});
  const detail = ports.length ? ` on host port(s) ${ports.join(', ')}` : '';
  return new Error(`Docker run failed for image ${spec.image}${detail}`, { cause });
}

async function run(
  client: DockerClient,
  spec: ContainerSpec,
  signal: AbortSignal,
): Promise<RunningContainer> {
  signal.throwIfAborted();
  validateHostPorts(spec);
  const seconds = stopSeconds(spec.stopTimeoutMs);
  const name = `tinfra-${randomUUID()}`;
  let id: string | undefined;
  let creating = false;
  try {
    await ensureImage(client, spec, signal);
    signal.throwIfAborted();
    creating = true;
    id = await client.create(spec, name);
    signal.throwIfAborted();
    await client.start(id);
    signal.throwIfAborted();
    const ports = await client.ports(id, spec.ports);
    signal.throwIfAborted();
    return running(client, id, ports, seconds);
  } catch (cause) {
    const failure: unknown = signal.aborted ? signal.reason : runFailure(spec, cause);
    return failStart(failure, async () => {
      if (creating) await client.remove(id ?? name);
    });
  }
}

/** Injects a client for the runtime without connecting eagerly. */
export function createRuntime(load: () => Promise<DockerClient>): ContainerRuntime {
  return {
    async run(spec, { signal }) {
      signal.throwIfAborted();
      return run(await load(), spec, signal);
    },
    async build(spec, options) {
      options.signal.throwIfAborted();
      const context = resolve(spec.context);
      const tag = imageTag({ ...spec, context });
      await (await load()).build({ ...spec, context }, tag, options);
      return tag;
    },
    async list(key) {
      const client = await load();
      try {
        return await client.list(key);
      } catch (cause) {
        throw new Error('Docker list failed', { cause });
      }
    },
    async removeAll(ids, { signal }) {
      signal.throwIfAborted();
      const client = await load();
      try {
        await Promise.all(ids.map((id) => client.remove(id)));
      } catch (cause) {
        throw new Error('Docker remove failed', { cause });
      }
    },
    async listByLabel(label) {
      const client = await load();
      try {
        return await client.listByLabel(label);
      } catch (cause) {
        throw new Error('Docker list failed', { cause });
      }
    },
  };
}
