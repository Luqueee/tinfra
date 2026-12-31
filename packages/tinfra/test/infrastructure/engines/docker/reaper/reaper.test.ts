import { createServer } from 'node:net';
import type { Server, Socket } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ContainerRuntime,
  ContainerSpec,
} from '../../../../../src/runtime/resources/containers';
import { dockerSocket, startReaper } from '../../../../../src/infrastructure/engines/docker/reaper';

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  vi.unstubAllEnvs();
});

/** A stand-in for Ryuk: it answers whatever it receives and remembers it. */
async function ryuk(answer: string) {
  const received: string[] = [];
  const server = createServer((socket) => {
    socket.on('data', (data) => {
      received.push(String(data));
      socket.write(answer);
    });
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (typeof address !== 'object' || address === null) throw new Error('No address');
  return { port: address.port, received };
}

function runtimeFor(port: number, run: (spec: ContainerSpec) => void, removed: string[]) {
  const runtime: ContainerRuntime = {
    async run(spec) {
      run(spec);
      return {
        id: 'reaper',
        host: '127.0.0.1',
        ports: { 8080: port },
        exec: async () => ({ exitCode: 0, stdout: '' }),
        logs: async () => '',
        remove: async () => {},
      };
    },
    build: async () => 'built',
    listByLabel: async () => [],
    list: async () => [],
    removeAll: async (ids) => void removed.push(...ids),
  };
  return runtime;
}

describe('startReaper', () => {
  it('keeps the registration open when the startup signal aborts after a fragmented ACK', async () => {
    const server = createServer();
    servers.push(server);
    const received = new Promise<Socket>((resolve) => {
      server.once('connection', (socket) => {
        socket.once('data', () => {
          socket.write('A', () => resolve(socket));
        });
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (typeof address !== 'object' || address === null) throw new Error('No address');
    const controller = new AbortController();
    const started = startReaper(
      runtimeFor(address.port, () => {}, []),
      { socket: '/s', process: 'p1', signal: controller.signal },
    );
    const peer = await received;
    try {
      await new Promise<void>((resolve) => setImmediate(resolve));
      peer.write('CK\n');
      await started;
      controller.abort();
      await new Promise<void>((resolve, reject) => {
        peer.write('still open', (error) => (error ? reject(error) : resolve()));
      });
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(peer.readableEnded).toBe(false);
      expect(peer.destroyed).toBe(false);
    } finally {
      peer.destroy();
    }
  });

  it('rejects an oversized acknowledgement', async () => {
    const fake = await ryuk(' '.repeat(1025));
    const removed: string[] = [];
    await expect(
      startReaper(
        runtimeFor(fake.port, () => {}, removed),
        { socket: '/s', process: 'p1', signal: AbortSignal.timeout(5000) },
      ),
    ).rejects.toThrow('exceeded 1024 bytes');
    expect(removed).toEqual(['reaper']);
  });

  it('mounts the socket, registers the label and resolves on ACK', async () => {
    const fake = await ryuk('ACK\n');
    const specs: ContainerSpec[] = [];
    await startReaper(
      runtimeFor(fake.port, (spec) => specs.push(spec), []),
      { socket: '/run/docker.sock', process: 'p1', signal: AbortSignal.timeout(5000) },
    );
    expect(specs[0]?.mounts).toEqual([
      { type: 'bind', source: '/run/docker.sock', target: '/var/run/docker.sock' },
    ]);
    expect(specs[0]?.autoRemove).toBe(true);
    expect(specs[0]?.image).toMatch(/^testcontainers\/ryuk:/);
    expect(fake.received).toEqual(['label=tinfra.process=p1\r\n']);
  });

  it('removes the reaper and rejects when it does not acknowledge', async () => {
    const fake = await ryuk('NOPE\n');
    const removed: string[] = [];
    await expect(
      startReaper(
        runtimeFor(fake.port, () => {}, removed),
        { socket: '/s', process: 'p2', signal: AbortSignal.timeout(5000) },
      ),
    ).rejects.toThrow('The reaper answered');
    expect(removed).toEqual(['reaper']);
  });

  it('rejects when the signal aborts before the acknowledgement', async () => {
    const silent = createServer(() => {});
    servers.push(silent);
    await new Promise<void>((done) => silent.listen(0, '127.0.0.1', done));
    const address = silent.address();
    if (typeof address !== 'object' || address === null) throw new Error('No address');
    const removed: string[] = [];
    await expect(
      startReaper(
        runtimeFor(address.port, () => {}, removed),
        { socket: '/s', process: 'p3', signal: AbortSignal.timeout(200) },
      ),
    ).rejects.toThrow();
    expect(removed).toEqual(['reaper']);
  });
});

describe('startReaper before the reaper listens', () => {
  it('retries until it answers', async () => {
    let connections = 0;
    const server = createServer((socket) => {
      connections += 1;
      if (connections === 1) socket.destroy();
      else socket.on('data', () => socket.write('ACK\n'));
    });
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const address = server.address();
    if (typeof address !== 'object' || address === null) throw new Error('No address');
    await startReaper(
      runtimeFor(address.port, () => {}, []),
      { socket: '/s', process: 'p4', signal: AbortSignal.timeout(5000) },
    );
    expect(connections).toBe(2);
  });
});

describe('dockerSocket', () => {
  it('defaults to the standard socket', () => {
    vi.stubEnv('DOCKER_HOST', '');
    expect(dockerSocket()).toBe('/var/run/docker.sock');
  });

  it('follows a Unix DOCKER_HOST and an explicit socketPath', () => {
    vi.stubEnv('DOCKER_HOST', 'unix:///home/me/docker.sock');
    expect(dockerSocket()).toBe('/home/me/docker.sock');
    expect(dockerSocket({ socketPath: '/other.sock' })).toBe('/other.sock');
  });

  it('refuses a daemon a bind mount cannot reach', () => {
    vi.stubEnv('DOCKER_HOST', 'tcp://10.0.0.5:2375');
    expect(() => dockerSocket()).toThrow('is not a Unix socket');
    expect(() => dockerSocket({ host: 'build.example' })).toThrow('is remote');
  });
});
