import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifest, write } from 'tinfra/project';
import { postgres } from 'tinfra/resources';
import { probe } from '../../src/probe';
import type { ProbeResult } from '../../src/probe';

const node = (script: string) => [process.execPath, '-e', script];
const listen = (host: string) =>
  `require('node:http').createServer((_, r) => r.end('ok')).listen(Number(process.env.PORT), '${host}')`;
const tcp = (timeoutMs: number) => ({ type: 'tcp', timeoutMs }) as const;

function problems(result: ProbeResult) {
  if (result.ok) throw new Error('expected problems');
  return result.problems;
}

describe('consent', () => {
  it('starts nothing and lists what it would run', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kit-probe-'));
    const marker = join(dir, 'ran');
    const declared = manifest.plan().service('api', {
      command: node(`require('node:fs').writeFileSync(${JSON.stringify(marker)}, '1')`),
      ready: { type: 'started' },
    });
    const [refused] = problems(await probe(declared));
    expect(refused?.code).toBe('consent-required');
    expect(refused?.message).toContain('service "api"');
    expect(existsSync(marker)).toBe(false);
  });

  it('runs nothing of a manifest in another format, even when confirmed', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kit-probe-'));
    const marker = join(dir, 'ran');
    const command = node(`require('node:fs').writeFileSync(${JSON.stringify(marker)}, '1')`);
    const old = { kind: 'service', name: 'api', command, ready: { type: 'started' } };
    const result: unknown = await Reflect.apply(probe, undefined, [
      { version: 1, bindings: [old] },
      { confirm: true },
    ]);
    expect(result).toMatchObject({ ok: false, problems: [{ code: 'unsupported-version' }] });
    expect(existsSync(marker)).toBe(false);
  });

  it('waits for every condition of a group', async () => {
    const declared = manifest.plan().service('api', {
      command: node(listen('127.0.0.1')),
      listen: { env: 'PORT' },
      ready: { all: [{ type: 'http', path: '/', status: 200 }, tcp(5000)], timeoutMs: 10_000 },
    });
    expect(await probe(declared, { confirm: true })).toEqual({ ok: true, ready: ['api'] });
  });

  it('runs what the allow list covers', async () => {
    const declared = manifest.plan().service('api', {
      command: node(listen('127.0.0.1')),
      listen: { env: 'PORT' },
      ready: tcp(5000),
    });
    expect(await probe(declared, { allow: [process.execPath] })).toEqual({
      ok: true,
      ready: ['api'],
    });
  });

  it('asks to allow the image a database will run, not the default of its engine', async () => {
    const declared = manifest
      .plan()
      .database('db', { engine: 'postgres', container: { image: 'postgres:16-alpine' } })
      // Never allowed, so that a wrong answer about the database cannot pull an image.
      .service('api', { command: node(''), ready: { type: 'started' } });
    const [refused] = problems(await probe(declared, { allow: [postgres.spec.defaultImage] }));
    expect(refused?.code).toBe('consent-required');
    expect(refused?.message).toContain('database "db": postgres, image postgres:16-alpine');
  });

  it('refuses when only part of it is allowed', async () => {
    const declared = manifest
      .plan()
      .service('a', { command: node(''), ready: { type: 'started' } })
      .container('b', {
        image: 'mongo:7',
        endpoints: { url: { protocol: 'mongodb', port: 27017 } },
      });
    expect(problems(await probe(declared, { allow: [process.execPath] }))[0]?.message).toContain(
      'image mongo:7',
    );
  });
});

describe('data no type has checked', () => {
  const box = {
    kind: 'container',
    name: 'a',
    image: 'x',
    endpoints: { api: { protocol: 'tcp', port: 80 } },
  };
  const service = { kind: 'service', name: 'a', command: ['x'], ready: { type: 'started' } };
  const database = { kind: 'database', name: 'a', engine: 'redis' };

  it.each([
    ['bad-image', { ...database, container: [] }],
    ['bad-image', { ...database, container: null }],
    ['bad-endpoint', { ...box, endpoints: null }],
    ['bad-endpoint', { ...box, endpoints: [] }],
    ['bad-endpoint', { ...box, endpoints: { api: null } }],
    ['bad-expose', { ...box, expose: null }],
    ['bad-expose', { ...box, expose: { url: 1 } }],
    ['bad-ready', { ...box, ready: null }],
    ['bad-ready', { ...box, ready: { type: 'exec' } }],
    [
      'bad-ready',
      { ...service, ready: { any: [{ type: 'started' }, { type: 'exec', command: ['x'] }] } },
    ],
    ['bad-ready', { ...service, ready: undefined }],
    ['bad-listen', { ...service, listen: [] }],
    ['bad-env-name', { ...service, ready: { type: 'tcp' }, listen: { env: null } }],
    ['unknown-kind', { ...box, kind: 'pod' }],
    ['unknown-kind', { ...box, kind: 'constructor' }],
  ])('is refused as %s before anything is written or started: %j', async (code, binding) => {
    const data = { version: 2, bindings: [binding] };
    const probed: unknown = await Reflect.apply(probe, undefined, [data, { confirm: true }]);
    const expected: unknown = expect.arrayContaining([expect.objectContaining({ code })]);
    expect(probed).toMatchObject({ ok: false, problems: expected });
    const dir = await mkdtemp(join(tmpdir(), 'kit-probe-'));
    await expect(
      Reflect.apply(write, undefined, [data, join(dir, 'tinfra.config.ts')]),
    ).rejects.toMatchObject({ code: 'invalid_manifest' });
    expect(await readdir(dir)).toEqual([]);
  });
});

const run = (declared: ReturnType<typeof manifest.plan>, extra = {}) =>
  probe(declared, { confirm: true, ...extra });

describe('what goes wrong', () => {
  it('names the variables a program reports missing', async () => {
    const declared = manifest.plan().service('api', {
      command: node("console.error('fatal: DATABASE_URL is required'); process.exit(1)"),
      listen: { env: 'PORT' },
      ready: tcp(5000),
    });
    const [found] = problems(await run(declared));
    expect(found).toMatchObject({ name: 'api', code: 'missing-env' });
    expect(found?.message).toContain('DATABASE_URL');
    expect(found?.logTail).toContain('fatal');
  });

  it('reports the exit status of a program that dies without saying why', async () => {
    const declared = manifest.plan().service('api', {
      command: node('process.exit(7)'),
      listen: { env: 'PORT' },
      ready: tcp(5000),
    });
    const [found] = problems(await run(declared));
    expect(found?.code).toBe('exited');
    expect(found?.message).toContain('code 7');
  });

  it('says nothing listens, with the end of the output', async () => {
    const declared = manifest.plan().service('api', {
      command: node("console.log('connecting to the queue'); setInterval(() => {}, 1000)"),
      listen: { env: 'PORT' },
      ready: tcp(800),
    });
    const [found] = problems(await run(declared));
    expect(found?.code).toBe('no-listener');
    expect(found?.logTail).toContain('connecting to the queue');
  });

  it('notices a port open only on ::1', async () => {
    const declared = manifest.plan().service('api', {
      command: node(listen('::1')),
      listen: { env: 'PORT' },
      ready: tcp(1500),
    });
    expect(problems(await run(declared))[0]?.code).toBe('other-address');
  });

  it('redacts secret values from what it shows', async () => {
    const declared = manifest.plan().service('api', {
      command: node("console.error('boot with ' + process.env.TOKEN); process.exit(2)"),
      listen: { env: 'PORT' },
      env: { TOKEN: manifest.secret('KIT_TEST_TOKEN') },
      ready: tcp(5000),
    });
    const [found] = problems(await run(declared, { env: { KIT_TEST_TOKEN: 's3cr3t-value' } }));
    expect(found?.logTail).toBe('boot with [redacted]');
  });

  it('does not start when a secret is not set', async () => {
    const declared = manifest.plan().service('api', {
      command: node(''),
      env: { TOKEN: manifest.secret('KIT_TEST_MISSING') },
      ready: { type: 'started' },
    });
    expect(problems(await run(declared, { env: {} }))[0]).toMatchObject({
      code: 'secret-not-set',
      name: 'api',
    });
  });

  it('stops everything at the deadline', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kit-probe-'));
    const pidFile = join(dir, 'pid');
    const declared = manifest.plan().service('api', {
      command: node(
        `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000)`,
      ),
      listen: { env: 'PORT' },
      ready: tcp(60_000),
    });
    const [found] = problems(await run(declared, { deadlineMs: 1500 }));
    expect(found?.code).toBe('deadline');
    const pid = Number(await readFile(pidFile, 'utf8'));
    expect(() => process.kill(pid, 0)).toThrow();
  });
});

/** A port that was free a moment ago. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('No TCP port');
  await new Promise((resolve) => server.close(resolve));
  return address.port;
}

describe('a service on a fixed port', () => {
  it('gets the values of env as written, even the ones that look like a placeholder', async () => {
    const seen = join(await mkdtemp(join(tmpdir(), 'kit-probe-')), 'seen');
    const port = await freePort();
    const script = `require('node:fs').writeFileSync(${JSON.stringify(seen)}, process.env.PORT); require('node:http').createServer((_, r) => r.end('ok')).listen(${port}, '127.0.0.1')`;
    const declared = manifest.plan().service('api', {
      command: node(script),
      listen: { port },
      env: { PORT: '{port}' },
      ready: tcp(10_000),
    });
    expect(await run(declared)).toEqual({ ok: true, ready: ['api'] });
    expect(await readFile(seen, 'utf8')).toBe('{port}');
  });
});

it('uses a container runtime that is a class instance', async () => {
  class Engine {
    readonly #reason = 'no room in this engine';
    async run(): Promise<never> {
      throw new Error(this.#reason);
    }
    async build(): Promise<never> {
      throw new Error(this.#reason);
    }
    async list() {
      return [];
    }
    async listByLabel() {
      return [];
    }
    async removeAll() {}
  }
  const declared = manifest.plan().container('cache', {
    image: 'redis:7',
    endpoints: { main: { protocol: 'redis', port: 6379 } },
  });
  const result = await probe(declared, {
    confirm: true,
    capabilities: { containers: new Engine() },
  });
  expect(JSON.stringify(problems(result))).toContain('no room in this engine');
});
