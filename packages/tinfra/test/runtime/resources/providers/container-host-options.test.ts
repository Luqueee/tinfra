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
      { proxy: container({ image: 'nginx', network: 'host', port: 8081, ready: exec }) },
      async (session) => session.outputs.proxy,
      { capabilities: { containers: runtime } },
    );
    expect(started[0]).toMatchObject({ network: 'host', ports: [] });
    expect(outputs).toMatchObject({ host: '127.0.0.1', port: '8081', address: '127.0.0.1:8081' });
  });

  it('rejects a pinned host port', () => {
    expect(call({ network: 'host', port: 80, hostPort: 8080 })).toThrow('hostPort cannot be used');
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
          volumes: ['/data'],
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
      volumes: ['/data'],
      stopTimeoutMs: 30_000,
    });
  });

  it('resolves a relative bind against the working directory and keeps :ro', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tinfra-bind-'));
    directories.push(dir);
    await writeFile(join(dir, 'a.conf'), '');
    const relative = join('.', 'package.json');
    const { runtime, started } = platform();
    await withSession(
      {
        app: container({
          image: 'x',
          binds: { [join(dir, 'a.conf')]: '/etc/a.conf:ro', [relative]: '/etc/p.json' },
          ready: exec,
        }),
      },
      async () => {},
      { capabilities: { containers: runtime } },
    );
    expect(started[0]?.binds).toEqual({
      [join(dir, 'a.conf')]: '/etc/a.conf:ro',
      [resolve('package.json')]: '/etc/p.json',
    });
  });

  it('fails before creating the container when a bind source does not exist', async () => {
    const { runtime, started } = platform();
    const missing = join(tmpdir(), 'tinfra-missing-bind');
    const error = await withSession(
      { app: container({ image: 'x', binds: { [missing]: '/etc/a' }, ready: exec }) },
      async () => {},
      { capabilities: { containers: runtime } },
    ).catch((cause: unknown) => cause);
    expect(String(error instanceof Error ? error.cause : error)).toContain(
      `Bind host path ${missing} does not exist`,
    );
    expect(started).toHaveLength(0);
  });

  it('rejects values no engine should receive', () => {
    expect(call({ capAdd: ['cap_net_admin'] })).toThrow('capability name');
    expect(call({ capDrop: ['--privileged'] })).toThrow('capability name');
    expect(call({ capAdd: ['CAP_NET_ADMIN'] })).toThrow('capability name');
    expect(call({ capDrop: ['CAP_CHOWN'] })).toThrow('capability name');
    for (const stopTimeoutMs of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648])
      expect(call({ stopTimeoutMs })).toThrow('stopTimeoutMs');
    expect(call({ volumes: ['data'] })).toThrow('absolute path');
    expect(call({ volumes: ['/data:/x'] })).toThrow('absolute path');
    expect(call({ binds: { '/a': 'relative' } })).toThrow('absolute path');
    expect(call({ binds: { '/a': '/data', '/b': '/data:ro' } })).toThrow('mounted twice');
    expect(call({ binds: { '/a': '/data' }, volumes: ['/data'] })).toThrow('mounted twice');
  });
});
