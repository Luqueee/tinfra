import { expect, it, vi } from 'vitest';
import { loopbackContainer } from '../../../../../src/infrastructure/engines/testcontainers/api/adapter';

const state = vi.hoisted(() => ({ bindings: {}, createOpts: {} as Record<string, unknown> }));
vi.mock('testcontainers', () => {
  class GenericContainer {
    protected hostConfig = { PortBindings: {} };
    protected createOpts: Record<string, unknown> = {};
    withWaitStrategy() {
      return this;
    }
    withExposedPorts(..._ports: unknown[]) {
      return this;
    }
    async start() {
      state.bindings = this.hostConfig.PortBindings;
      state.createOpts = this.createOpts;
    }
  }
  return { GenericContainer };
});

it('passes loopback bindings for random and pinned ports to Docker', async () => {
  const library = await import('testcontainers');
  const container = loopbackContainer(library, { image: 'image' }).withExposedPorts(80, {
    container: 81,
    host: 12345,
  });
  await container.start();
  expect(state.bindings).toEqual({
    '80/tcp': [{ HostIp: '127.0.0.1', HostPort: '0' }],
    '81/tcp': [{ HostIp: '127.0.0.1', HostPort: '12345' }],
  });
});

it('puts anonymous volumes and the stop timeout in the create request', async () => {
  const library = await import('testcontainers');
  await loopbackContainer(library, {
    image: 'image',
    mounts: [{ type: 'volume', target: '/data' }],
    stopTimeoutMs: 30_000,
  }).start();
  expect(state.createOpts).toEqual({ Volumes: { '/data': {} }, StopTimeout: 30 });
});
