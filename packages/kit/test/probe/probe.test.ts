import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifest } from 'tinfra/project';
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

  it('runs what the allow list covers', async () => {
    const declared = manifest.plan().service('api', {
      command: node(listen('127.0.0.1')),
      env: { PORT: '{port}' },
      ready: tcp(5000),
    });
    expect(await probe(declared, { allow: [process.execPath] })).toEqual({
      ok: true,
      ready: ['api'],
    });
  });

  it('refuses when only part of it is allowed', async () => {
    const declared = manifest
      .plan()
      .service('a', { command: node(''), ready: { type: 'started' } })
      .container('b', { image: 'mongo:7', port: 27017 });
    expect(problems(await probe(declared, { allow: [process.execPath] }))[0]?.message).toContain(
      'image mongo:7',
    );
  });
});

const run = (declared: ReturnType<typeof manifest.plan>, extra = {}) =>
  probe(declared, { confirm: true, ...extra });

describe('what goes wrong', () => {
  it('names the variables a program reports missing', async () => {
    const declared = manifest.plan().service('api', {
      command: node("console.error('fatal: DATABASE_URL is required'); process.exit(1)"),
      env: { PORT: '{port}' },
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
      env: { PORT: '{port}' },
      ready: tcp(5000),
    });
    const [found] = problems(await run(declared));
    expect(found?.code).toBe('exited');
    expect(found?.message).toContain('code 7');
  });

  it('says nothing listens, with the end of the output', async () => {
    const declared = manifest.plan().service('api', {
      command: node("console.log('connecting to the queue'); setInterval(() => {}, 1000)"),
      env: { PORT: '{port}' },
      ready: tcp(800),
    });
    const [found] = problems(await run(declared));
    expect(found?.code).toBe('no-listener');
    expect(found?.logTail).toContain('connecting to the queue');
  });

  it('notices a port open only on ::1', async () => {
    const declared = manifest.plan().service('api', {
      command: node(listen('::1')),
      env: { PORT: '{port}' },
      ready: tcp(1500),
    });
    expect(problems(await run(declared))[0]?.code).toBe('other-address');
  });

  it('redacts secret values from what it shows', async () => {
    const declared = manifest.plan().service('api', {
      command: node("console.error('boot with ' + process.env.TOKEN); process.exit(2)"),
      env: { PORT: '{port}', TOKEN: manifest.secret('KIT_TEST_TOKEN') },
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
      env: { PORT: '{port}' },
      ready: tcp(60_000),
    });
    const [found] = problems(await run(declared, { deadlineMs: 1500 }));
    expect(found?.code).toBe('deadline');
    const pid = Number(await readFile(pidFile, 'utf8'));
    expect(() => process.kill(pid, 0)).toThrow();
  });
});
