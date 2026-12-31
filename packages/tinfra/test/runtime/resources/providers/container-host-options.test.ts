import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ContainerRuntime, ContainerSpec } from '../../../../src/runtime/resources/containers';
import { withSession } from '../../../../src/runtime/execution';
import { container } from '../../../../src/runtime/resources/providers';

function platform() {
  const started: ContainerSpec[] = [];
  const runtime: ContainerRuntime = {
    async run(spec) {
      started.push(spec);
      return {
        id: 'c1',
        host: '127.0.0.1',
        ports: { 3000: 49200 },
        exec: async () => ({ exitCode: 0, stdout: '' }),
        logs: async () => '',
        remove: async () => {},
      };
    },
    build: async () => 'x',
    listByLabel: async () => [],
    list: async () => [],
    removeAll: async () => {},
  };
  return { runtime, started };
}

const exec = { type: 'exec', command: ['true'], timeoutMs: 1000 } as const;

// The types forbid these calls, so they go through `Reflect.apply`.
const call = (options: object) => () => {
  Reflect.apply(container, undefined, [{ image: 'x', ...options }]);
};

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('container on the host network', () => {
  it('publishes nothing and reports the port the container listens on', async () => {
    const { runtime, started } = platform();
    const outputs = await withSession(
      {
        proxy: container({
          image: 'nginx',
          network: 'host',
          endpoints: { url: { protocol: 'http', port: 8081 } },
          ready: exec,
        }),
      },
      async (session) => session.outputs.proxy,
      { capabilities: { containers: runtime } },
    );
    expect(started[0]).toMatchObject({ network: 'host', ports: [] });
    expect(outputs).toEqual({ url: 'http://127.0.0.1:8081' });
  });

  it('rejects a pinned host port', () => {
    const pinned = { url: { protocol: 'http', port: 80, hostPort: 8080 } };
    expect(call({ network: 'host', endpoints: pinned })).toThrow('cannot set hostPort');
    expect(call({ network: 'bridge' })).toThrow('only "host"');
  });
});

describe('container host options', () => {
  it('passes capabilities, anonymous volumes and the stop timeout to the runtime', async () => {
    const { runtime, started } = platform();
    await withSession(
      {
        app: container({
          image: 'x',
          capDrop: ['ALL'],
          capAdd: ['SYS_ADMIN'],
          mounts: [{ type: 'volume', target: '/data' }],
          stopTimeoutMs: 30_000,
          ready: exec,
        }),
      },
      async () => {},
      { capabilities: { containers: runtime } },
    );
    expect(started[0]).toMatchObject({
      capDrop: ['ALL'],
      capAdd: ['SYS_ADMIN'],
      mounts: [{ type: 'volume', target: '/data' }],
      stopTimeoutMs: 30_000,
    });
  });

  it('resolves a relative bind source and keeps the rest of each mount', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tinfra-bind-'));
    directories.push(dir);
    const file = join(dir, 'a.conf');
    await writeFile(file, '');
    const { runtime, started } = platform();
    await withSession(
      {
        app: container({
          image: 'x',
          mounts: [
            { type: 'bind', source: file, target: '/etc/a.conf', readOnly: true },
            { type: 'bind', source: file, target: '/etc/again.conf' },
            { type: 'bind', source: 'package.json', target: '/etc/p.json' },
            { type: 'volume', target: '/data' },
          ],
          ready: exec,
        }),
      },
      async () => {},
      { capabilities: { containers: runtime } },
    );
    expect(started[0]?.mounts).toEqual([
      { type: 'bind', source: file, target: '/etc/a.conf', readOnly: true },
      { type: 'bind', source: file, target: '/etc/again.conf' },
      { type: 'bind', source: resolve('package.json'), target: '/etc/p.json' },
      { type: 'volume', target: '/data' },
    ]);
  });

  it.each([
    ['does not exist', join(tmpdir(), 'tinfra-missing-bind')],
    ['must not contain ":"', '/tmp/a:ro'],
  ])('fails before creating the container when a bind source %s', async (message, source) => {
    const { runtime, started } = platform();
    const app = container({
      image: 'x',
      mounts: [{ type: 'bind', source, target: '/etc/a' }],
      ready: exec,
    });
    const error = await withSession({ app }, async () => {}, {
      capabilities: { containers: runtime },
    }).catch((cause: unknown) => cause);
    expect(String(error instanceof Error ? error.cause : error)).toContain(message);
    expect(started).toHaveLength(0);
  });

  it('rejects values no engine should receive', () => {
    expect(call({ capAdd: ['cap_net_admin'] })).toThrow('capability name');
    expect(call({ capDrop: ['--privileged'] })).toThrow('capability name');
    expect(call({ capAdd: ['CAP_NET_ADMIN'] })).toThrow('capability name');
    expect(call({ capDrop: ['CAP_CHOWN'] })).toThrow('capability name');
    for (const stopTimeoutMs of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648])
      expect(call({ stopTimeoutMs })).toThrow('stopTimeoutMs');
    const mounts = (...value: object[]) => call({ mounts: value, ready: exec });
    const volume = { type: 'volume', target: '/data' };
    expect(mounts({ type: 'volume', target: 'data' })).toThrow('absolute path');
    expect(mounts({ type: 'volume', target: '/data:ro' })).toThrow('absolute path');
    expect(mounts({ type: 'tmpfs', target: '/data' })).toThrow('"bind" or "volume"');
    expect(mounts({ type: 'bind', target: '/data' })).toThrow('needs a source');
    expect(mounts({ type: 'bind', source: '/a', target: '/b', readonly: true })).toThrow(
      'does not take "readonly"',
    );
    expect(mounts({ ...volume, source: '/a' })).toThrow('does not take "source"');
    expect(mounts(volume, { type: 'bind', source: '/a', target: '/data' })).toThrow(
      'mounted twice',
    );
    for (const target of ['/data/', '/tmp/../data', '//data'])
      expect(mounts(volume, { type: 'volume', target })).toThrow('mounted twice');
    expect(mounts({ type: 'volume', target: '/data/..' })).toThrow('the root');
    expect(mounts({ type: 'volume', target: '/a\0' })).toThrow('absolute path');
    expect(mounts({ type: 'bind', source: '/a\0', target: '/b' })).toThrow('needs a source');
  });
});
