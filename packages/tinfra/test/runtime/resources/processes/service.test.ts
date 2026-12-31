import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ResourceError, withSession } from '../../../../src/runtime/execution';
import { external } from '../../../../src/runtime/resources/providers';
import { job, logs, service, serviceWith } from '../../../../src/runtime/resources/processes';
import { handle, ref } from '../../../../src/runtime/resources';

const server = `
const http = require('node:http');
const server = http.createServer((req, res) => res.end(process.env.DATABASE_URL));
server.listen(0, '127.0.0.1', () => console.log('TINFRA_READY http://127.0.0.1:' + server.address().port));
`;

describe('service', () => {
  it('describes what is spoken at `url` only when it says so and has a port', () => {
    const command = [process.execPath];
    const ready = { type: 'tcp' } as const;
    const endpoints = { url: { protocol: 'http' } } as const;
    expect(service({ command, ready, endpoints }).endpoints).toBe(endpoints);
    expect(serviceWith({})({ command, ready, endpoints }).endpoints).toBe(endpoints);
    expect(service({ command, ready }).endpoints).toEqual({});
    const started = { command, ready: { type: 'started' }, endpoints };
    expect(() => {
      Reflect.apply(service, undefined, [started]);
    }).toThrow(expect.objectContaining({ code: 'invalid_options' }));
  });

  it('starts after the resource it references and receives its output', async () => {
    const api = service({
      command: [process.execPath, '-e', server],
      env: { DATABASE_URL: ref(handle<{ url: string }>('db'), 'url') },
      ready: { type: 'http', path: '/health', timeoutMs: 2000 },
    });
    const body = await withSession(
      { api, db: external({ url: 'postgres://staging/app' }) },
      async (session) => {
        const url = session.outputs.api?.url;
        if (!url) throw new Error('Missing service URL');
        return (await fetch(url)).text();
      },
    );
    expect(body).toBe('postgres://staging/app');
  });

  it('accepts a TCP probe on the announced port', async () => {
    const api = service({
      command: [process.execPath, '-e', server],
      ready: { type: 'tcp', timeoutMs: 2000 },
    });
    await withSession({ api }, async (session) => {
      expect(session.outputs.api?.url).toMatch(/^http:\/\/127\.0\.0\.1:/);
    });
  });

  it('requires the configured HTTP status', async () => {
    const api = service({
      command: [process.execPath, '-e', server],
      ready: { type: 'http', path: '/', status: 201, timeoutMs: 300 },
    });
    const error = await withSession({ api }, async () => {}).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(Error);
    if (!(error instanceof Error)) throw new Error('Expected readiness failure');
    expect(String(error.cause)).toContain('http / returned 200');
  });
});

describe('serviceWith', () => {
  it('applies shared cwd, env, observer and dependencies, and lets each service override them', () => {
    const observe = { output: () => {} };
    const kena = serviceWith({
      cwd: '/srv',
      env: { INFISICAL_URL: 'http://infisical', MODE: 'shared' },
      observe,
      dependsOn: [handle('infisical')],
    });
    const gateway = kena({
      command: ['./gateway'],
      env: { MODE: 'own' },
      dependsOn: [handle('db')],
      ready: { type: 'tcp' },
    });
    expect(gateway.config).toMatchObject({ cwd: '/srv', observe });
    expect(gateway.inputs).toEqual({ INFISICAL_URL: 'http://infisical', MODE: 'own' });
    expect(gateway.dependsOn).toEqual([handle('infisical'), handle('db')]);
    const worker = kena({ command: ['./w'], cwd: '/elsewhere', ready: { type: 'started' } });
    expect(worker.config.cwd).toBe('/elsewhere');
  });
});

const node = (body: string) => [process.execPath, '-e', body];

describe('a job', () => {
  it('is ready when the command exits 0 and what depends on it starts afterwards', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tinfra-job-'));
    const marker = join(dir, 'migrated');
    const seen: string[] = [];
    try {
      const migrate = job({
        command: node(
          `setTimeout(() => { require('node:fs').writeFileSync(process.env.MARKER, 'done'); console.log('applied'); }, 300)`,
        ),
        env: { MARKER: marker },
      });
      const api = service({
        command: node(
          `console.log('marker:' + require('node:fs').existsSync(process.env.MARKER)); setInterval(() => {}, 1000)`,
        ),
        env: { MARKER: marker },
        dependsOn: [handle('migrate')],
        ready: { type: 'started', settleMs: 300 },
        observe: { output: (line) => seen.push(line) },
      });
      await withSession({ api, migrate }, async ({ outputs }) => {
        expect(await logs({ log: outputs.migrate?.log ?? '' }).text()).toBe('applied\n');
      });
      expect(seen).toEqual(['marker:true']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('can be waited for through a reference to its log', async () => {
    const migrate = job({ command: node('console.log("ok")') });
    const consumer = service({
      command: node('setInterval(() => {}, 1000)'),
      env: { LOG: ref(migrate, 'log') },
      ready: { type: 'started', settleMs: 100 },
    });
    await withSession({ migrate, consumer }, async ({ outputs }) => {
      expect(Object.keys(outputs)).toEqual(['migrate', 'consumer']);
    });
  });

  it('fails the session when its command does not exist, instead of waiting forever', async () => {
    const migrate = job({ command: ['/nonexistent/bin/migrate', 'up'] });
    const error: unknown = await withSession({ migrate }, async () => undefined).catch(
      (e: unknown) => e,
    );
    if (!(error instanceof ResourceError)) throw new Error('expected a ResourceError');
    expect(error.id).toBe('migrate');
    expect(String(error.cause)).toContain('Job "migrate" could not start');
    expect(String(error.cause)).toContain('ENOENT');
  });

  it('fails the session with the exit status and the end of its output, before anything depends on it starts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tinfra-job-'));
    const marker = join(dir, 'started');
    try {
      const migrate = job({ command: node('console.log("no such table"); process.exit(3)') });
      const api = service({
        command: node(
          `require('node:fs').writeFileSync(process.env.MARKER, 'x'); setInterval(() => {}, 1000)`,
        ),
        env: { MARKER: marker },
        dependsOn: [handle('migrate')],
        ready: { type: 'started', settleMs: 100 },
      });
      const error: unknown = await withSession({ migrate, api }, async () => undefined).catch(
        (e: unknown) => e,
      );
      if (!(error instanceof ResourceError)) throw new Error('expected a ResourceError');
      expect(error.id).toBe('migrate');
      expect(String(error.cause)).toContain('Job "migrate" exited with code 3');
      expect(String(error.cause)).toContain('no such table');
      await expect(writeFile(marker, '', { flag: 'wx' })).resolves.toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
