import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type {
  ContainerRuntime,
  ContainerSpec,
  RunningContainer,
} from '../../../../runtime/resources/containers';
import { imageTag, validateHostPorts } from '../../../../runtime/resources/containers';
import type { DockerClient } from './client';

function running(
  client: DockerClient,
  id: string,
  ports: Readonly<Record<number, number>>,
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
    async logs() {
      try {
        return await client.logs(id);
      } catch (cause) {
        throw new Error('Docker logs failed', { cause });
      }
    },
    async remove({ signal }) {
      signal.throwIfAborted();
      try {
        await client.remove(id);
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

async function run(
  client: DockerClient,
  spec: ContainerSpec,
  signal: AbortSignal,
): Promise<RunningContainer> {
  signal.throwIfAborted();
  validateHostPorts(spec);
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
    return running(client, id, ports);
  } catch (cause) {
    if (creating) await client.remove(id ?? name);
    if (signal.aborted) throw signal.reason;
    const ports = Object.values(spec.hostPorts ?? {});
    throw new Error(
      ports.length
        ? `Docker run failed for image ${spec.image} on host port(s) ${ports.join(', ')}`
        : `Docker run failed for image ${spec.image}`,
      { cause },
    );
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
