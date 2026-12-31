import { Readable } from 'node:stream';
import { beforeEach, expect, it, vi } from 'vitest';
import { createApiRuntime } from '../../../../../src/infrastructure/engines/docker/api';

const docker = vi.hoisted(() => ({
  imageInspect: vi.fn(),
  pull: vi.fn(),
  create: vi.fn(),
  start: vi.fn(),
  inspect: vi.fn(),
  exec: vi.fn(),
  execStart: vi.fn(),
  execInspect: vi.fn(),
  logs: vi.fn(),
  stop: vi.fn(),
  remove: vi.fn(),
  list: vi.fn(),
}));
function Docker() {
  return {
    getImage: () => ({ inspect: docker.imageInspect }),
    pull: docker.pull,
    createContainer: docker.create,
    getContainer: () => ({
      start: docker.start,
      inspect: docker.inspect,
      exec: docker.exec,
      logs: docker.logs,
      stop: docker.stop,
      remove: docker.remove,
    }),
    listContainers: docker.list,
  };
}
vi.mock('dockerode', () => ({ default: Docker }));

function frame(type: number, text: string): Buffer {
  const payload = Buffer.from(text);
  const header = Buffer.alloc(8);
  header[0] = type;
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

beforeEach(() => {
  vi.resetAllMocks();
  docker.imageInspect.mockResolvedValue({});
  docker.create.mockResolvedValue({ id: 'id' });
  docker.start.mockResolvedValue(undefined);
  docker.inspect.mockResolvedValue({
    NetworkSettings: { Ports: { '80/tcp': [{ HostPort: '12345' }] } },
  });
  docker.exec.mockResolvedValue({ start: docker.execStart, inspect: docker.execInspect });
  docker.execStart.mockResolvedValue(
    Readable.from([Buffer.concat([frame(1, 'out'), frame(2, 'err')])]),
  );
  docker.execInspect.mockResolvedValue({ ExitCode: 7 });
  docker.logs.mockResolvedValue(Buffer.concat([frame(1, 'out'), frame(2, 'err')]));
  docker.stop.mockResolvedValue(undefined);
  docker.remove.mockResolvedValue(undefined);
  docker.list.mockResolvedValue([{ Id: 'id' }]);
});

it('reads the logs since the last start by the engine clock, to the nanosecond', async () => {
  const container = await createApiRuntime().run(
    { image: 'image', labels: {}, ports: [] },
    { signal: new AbortController().signal },
  );
  docker.inspect.mockResolvedValue({ State: { StartedAt: '2026-01-02T03:04:05.000000123Z' } });
  await container.logs({ sinceStart: true });
  const seconds = Date.UTC(2026, 0, 2, 3, 4, 5) / 1000;
  expect(docker.logs).toHaveBeenLastCalledWith(
    expect.objectContaining({ since: `${seconds}.000000123` }),
  );
});

it('maps Docker options, demultiplexes output, and filters labels', async () => {
  const runtime = createApiRuntime();
  const signal = new AbortController().signal;
  const container = await runtime.run(
    {
      image: 'image',
      env: { PASSWORD: 'secret' },
      labels: { app: 'test' },
      ports: [80],
      command: ['sleep', '60'],
    },
    { signal },
  );
  const name: unknown = docker.create.mock.calls[0]?.[0]?.name;
  expect(name).toMatch(/^tinfra-/);
  expect(docker.create).toHaveBeenCalledWith({
    name,
    Image: 'image',
    Env: ['PASSWORD=secret'],
    Labels: { app: 'test' },
    Cmd: ['sleep', '60'],
    StopTimeout: 10,
    ExposedPorts: { '80/tcp': {} },
    HostConfig: { PortBindings: { '80/tcp': [{ HostIp: '127.0.0.1', HostPort: '' }] } },
  });
  expect(container.ports).toEqual({ 80: 12345 });
  expect(await container.exec(['echo'], { signal })).toEqual({ exitCode: 7, stdout: 'out' });
  expect(await container.logs()).toBe('outerr');
  expect(await runtime.listByLabel({ key: 'app', value: 'test' })).toEqual(['id']);
  expect(docker.list).toHaveBeenCalledWith({ all: true, filters: { label: ['app=test'] } });
  for (const statusCode of [404, 409]) {
    docker.remove.mockRejectedValue({ statusCode });
    // 409 is a removal under way, over once the container is gone.
    docker.inspect.mockRejectedValue({ statusCode: 404 });
    await container.remove({ signal });
  }
  expect(docker.remove).toHaveBeenCalledWith({ force: true, v: true });
});

it('binds pinned and random ports and rejects invalid mappings', async () => {
  const runtime = createApiRuntime();
  const signal = new AbortController().signal;
  await runtime.run(
    { image: 'image', labels: {}, ports: [80], hostPorts: { 80: 12345 } },
    { signal },
  );
  expect(docker.create).toHaveBeenCalledWith(
    expect.objectContaining({
      HostConfig: { PortBindings: { '80/tcp': [{ HostIp: '127.0.0.1', HostPort: '12345' }] } },
    }),
  );
  for (const host of [0, 65536, 1.5]) {
    await expect(
      runtime.run({ image: 'image', labels: {}, ports: [80], hostPorts: { 80: host } }, { signal }),
    ).rejects.toThrow('Invalid host port');
  }
  await expect(
    runtime.run({ image: 'image', labels: {}, ports: [80], hostPorts: { 81: 12345 } }, { signal }),
  ).rejects.toThrow('unpublished');
});

it('names the pinned port if Docker cannot start', async () => {
  docker.start.mockRejectedValue(new Error('port already allocated'));
  await expect(
    createApiRuntime().run(
      { image: 'image', labels: {}, ports: [80], hostPorts: { 80: 12345 } },
      { signal: new AbortController().signal },
    ),
  ).rejects.toThrow('12345');
});

it('pulls a missing image before creating', async () => {
  docker.imageInspect.mockRejectedValue({ statusCode: 404 });
  docker.pull.mockResolvedValue(Readable.from([Buffer.from('{"status":"done"}\n')]));
  await createApiRuntime().run(
    { image: 'image', labels: {}, ports: [] },
    { signal: new AbortController().signal },
  );
  expect(docker.pull).toHaveBeenCalledWith('image');
  expect(docker.pull.mock.invocationCallOrder[0]).toBeLessThan(
    docker.create.mock.invocationCallOrder[0] ?? 0,
  );
});

it('destroys an in-flight pull stream on abort', async () => {
  const controller = new AbortController();
  const reason = new Error('pull aborted');
  const stream = new Readable({
    read() {
      controller.abort(reason);
    },
  });
  docker.imageInspect.mockRejectedValue({ statusCode: 404 });
  docker.pull.mockResolvedValue(stream);
  await expect(
    createApiRuntime().run(
      { image: 'image', labels: {}, ports: [] },
      { signal: controller.signal },
    ),
  ).rejects.toBe(reason);
  expect(stream.destroyed).toBe(true);
  expect(docker.create).not.toHaveBeenCalled();
});

it('maps the host network, capabilities, anonymous volumes and stop timeout', async () => {
  const signal = new AbortController().signal;
  await createApiRuntime().run(
    {
      image: 'image',
      labels: {},
      ports: [],
      network: 'host',
      capDrop: ['ALL'],
      capAdd: ['SYS_ADMIN', 'SYS_CHROOT'],
      mounts: [
        { type: 'bind', source: '/etc/a.conf', target: '/etc/b.conf', readOnly: true },
        { type: 'volume', target: '/data' },
      ],
      stopTimeoutMs: 30_000,
    },
    { signal },
  );
  expect(docker.create.mock.calls[0]?.[0]).toMatchObject({
    Volumes: { '/data': {} },
    StopTimeout: 30,
    HostConfig: {
      NetworkMode: 'host',
      CapDrop: ['ALL'],
      CapAdd: ['SYS_ADMIN', 'SYS_CHROOT'],
      Binds: ['/etc/a.conf:/etc/b.conf:ro'],
    },
  });
  await expect(
    createApiRuntime().run(
      { image: 'image', labels: {}, ports: [80], network: 'host' },
      { signal },
    ),
  ).rejects.toThrow('host network');
});

it('mounts the host paths it is given and nothing otherwise', async () => {
  const runtime = createApiRuntime();
  const signal = new AbortController().signal;
  await runtime.run(
    {
      image: 'image',
      labels: {},
      ports: [],
      mounts: [{ type: 'bind', source: '/run/docker.sock', target: '/var/run/docker.sock' }],
    },
    { signal },
  );
  expect(docker.create.mock.calls[0]?.[0]?.HostConfig.Binds).toEqual([
    '/run/docker.sock:/var/run/docker.sock',
  ]);
  await runtime.run({ image: 'image', labels: {}, ports: [] }, { signal });
  expect(docker.create.mock.calls[1]?.[0]?.HostConfig.Binds).toBeUndefined();
});
