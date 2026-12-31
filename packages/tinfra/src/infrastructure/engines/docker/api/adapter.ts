import type Dockerode from 'dockerode';
import type { ContainerSpec } from '../../../../runtime/resources/containers';
import { bindString, splitMounts, stopSeconds } from '../../../../runtime/resources/containers';
import {
  buildWithClient,
  removeByApi,
  startedSince,
  stateByApi,
  stopByApi,
} from '../../engine-api';
import type { DockerClient } from './client';
import { collect, demux } from './streams';

function status(error: unknown, code: number): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    error.statusCode === code
  );
}

function hostConfig(spec: ContainerSpec, bindings: object, binds: readonly string[]) {
  return {
    PortBindings: bindings,
    ...(spec.autoRemove ? { AutoRemove: true } : {}),
    ...(binds.length === 0 ? {} : { Binds: [...binds] }),
    ...(spec.network === undefined ? {} : { NetworkMode: spec.network }),
    ...(spec.capAdd === undefined ? {} : { CapAdd: [...spec.capAdd] }),
    ...(spec.capDrop === undefined ? {} : { CapDrop: [...spec.capDrop] }),
  };
}

function options(spec: ContainerSpec, name: string) {
  const { binds, volumes } = splitMounts(spec);
  const exposed: Record<string, object> = {};
  const bindings: Record<string, { HostIp: string; HostPort: string }[]> = {};
  for (const port of spec.ports) {
    const key = `${port}/tcp`;
    exposed[key] = {};
    bindings[key] = [{ HostIp: '127.0.0.1', HostPort: String(spec.hostPorts?.[port] ?? '') }];
  }
  return {
    name,
    Image: spec.image,
    Labels: { ...spec.labels },
    Env: Object.entries(spec.env ?? {}).map(([key, value]) => `${key}=${value}`),
    ...(spec.command === undefined ? {} : { Cmd: [...spec.command] }),
    ExposedPorts: exposed,
    ...(volumes.length === 0
      ? {}
      : { Volumes: Object.fromEntries(volumes.map((path) => [path, {}])) }),
    StopTimeout: stopSeconds(spec.stopTimeoutMs),
    HostConfig: hostConfig(spec, bindings, binds.map(bindString)),
  };
}

function images(docker: Dockerode): Pick<DockerClient, 'imageExists' | 'pull'> {
  return {
    async imageExists(image) {
      try {
        await docker.getImage(image).inspect();
        return true;
      } catch (error) {
        if (status(error, 404)) return false;
        throw error;
      }
    },
    async pull(image, signal) {
      signal.throwIfAborted();
      const stream = await docker.pull(image);
      if (signal.aborted) {
        if ('destroy' in stream && typeof stream.destroy === 'function') stream.destroy();
        throw signal.reason;
      }
      const data = (await collect(stream, signal)).toString();
      for (const line of data.split('\n').filter(Boolean)) {
        const value: unknown = JSON.parse(line);
        if (
          typeof value === 'object' &&
          value !== null &&
          'error' in value &&
          typeof value.error === 'string'
        )
          throw new Error(value.error);
      }
    },
  };
}

function builds(docker: Dockerode): Pick<DockerClient, 'build'> {
  return { build: (spec, tag, run) => buildWithClient(docker, spec, tag, run) };
}

async function mappedPorts(docker: Dockerode, id: string, ports: readonly number[]) {
  const info = await docker.getContainer(id).inspect();
  const result: Record<number, number> = {};
  for (const port of ports) {
    const binding = info.NetworkSettings.Ports[`${port}/tcp`]?.[0];
    if (!binding) throw new Error(`Missing Docker port mapping for ${port}`);
    result[port] = Number(binding.HostPort);
  }
  return result;
}

function listing(docker: Dockerode): Pick<DockerClient, 'list' | 'listByLabel'> {
  return {
    async list(key) {
      const containers = await docker.listContainers({ all: true, filters: { label: [key] } });
      return containers.map((container) => ({
        id: container.Id,
        value: container.Labels[key] ?? '',
      }));
    },
    async listByLabel(label) {
      const containers = await docker.listContainers({
        all: true,
        filters: { label: [`${label.key}=${label.value}`] },
      });
      return containers.map((container) => container.Id);
    },
  };
}

export function adapt(docker: Dockerode): DockerClient {
  return {
    ...images(docker),
    ...listing(docker),
    ...builds(docker),
    async create(spec, name) {
      return (await docker.createContainer(options(spec, name))).id;
    },
    async start(id) {
      await docker.getContainer(id).start();
    },
    ports: (id, ports) => mappedPorts(docker, id, ports),
    async exec(id, command, signal) {
      const exec = await docker.getContainer(id).exec({
        Cmd: [...command],
        AttachStdout: true,
        AttachStderr: true,
        Tty: false,
        abortSignal: signal,
      });
      const stream = await exec.start({ Tty: false, abortSignal: signal });
      const output = demux(await collect(stream, signal));
      const info = await exec.inspect();
      if (info.ExitCode === null) throw new Error('Docker exec has no exit code');
      return { exitCode: info.ExitCode, stdout: output.stdout };
    },
    async logs(id, options) {
      const container = docker.getContainer(id);
      const since = options?.sinceStart ? { since: await startedSince(container) } : {};
      return demux(await container.logs({ stdout: true, stderr: true, follow: false, ...since }))
        .combined;
    },
    inspect: (id) => stateByApi(docker.getContainer(id)),
    stop: (id, seconds, signal) => stopByApi(docker.getContainer(id), seconds, signal),
    remove: (id) => removeByApi(docker.getContainer(id)),
  };
}
