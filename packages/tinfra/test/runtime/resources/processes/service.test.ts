import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ResourceError, withSession } from '../../../../src/runtime/execution';
import { external } from '../../../../src/runtime/resources/providers';
import { job, logs, service, serviceWith } from '../../../../src/runtime/resources/processes';
import { logPath, removeLog } from '../../../../src/runtime/resources/processes/logs';
import { handle, ref } from '../../../../src/runtime/resources';

const server = `
const http = require('node:http');
const server = http.createServer((req, res) => res.end(process.env.DATABASE_URL));
server.listen(0, '127.0.0.1', () => console.log('TINFRA_READY http://127.0.0.1:' + server.address().port));
`;

const node = (body: string) => [process.execPath, '-e', body];

/** A promise and what resolves it. */
function deferred() {
  const settle: (() => void)[] = [];
  const promise = new Promise<void>((resolve) => {
    settle.push(resolve);
  });
  return { promise, resolve: () => settle[0]?.() };
}

/** A probe that answers only when it is aborted, and says when it was asked and aborted. */
function pendingProbe() {
  const asked = deferred();
  const aborted = deferred();
  const probe = (_: unknown, { signal }: { readonly signal: AbortSignal }) =>
    new Promise<boolean>((resolve) => {
      signal.addEventListener('abort', () => {
        aborted.resolve();
        resolve(false);
      });
      asked.resolve();
    });
  return {
    condition: { type: 'probe', probe } as const,
    asked: asked.promise,
    aborted: aborted.promise,
  };
}

const starting = (session: string, signal: AbortSignal) => ({
  id: 'worker',
  session,
  signal,
  capabilities: {},
  report: () => {},
});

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

describe('grouped readiness', () => {
  it('needs every condition of an `all` group, whatever order they happen in', async () => {
    const api = service({
      command: node(`console.log('warm'); ${server}`),
      ready: { all: [{ type: 'log', matches: /warm/ }, { type: 'tcp' }], timeoutMs: 5000 },
    });
    await withSession({ api }, async (session) => {
      expect(session.outputs.api?.url).toMatch(/^http:\/\/127\.0\.0\.1:/);
    });
  });

  it('gives a process that needs no port no `url`, and fails at the deadline', async () => {
    const script = node(`console.log('up'); setInterval(() => {}, 1000)`);
    const worker = service({ command: script, ready: { any: [{ type: 'log', matches: /up/ }] } });
    await withSession({ worker }, async ({ outputs }) => {
      expect(Object.keys(outputs.worker ?? {})).toEqual(['log']);
    });
    const silent = service({
      command: script,
      ready: { all: [{ type: 'log', matches: /never/ }], timeoutMs: 300 },
    });
    const error = await withSession({ silent }, async () => {}).catch((cause: unknown) => cause);
    if (!(error instanceof ResourceError)) throw new Error('expected a ResourceError');
    expect(String(error.cause)).toContain('was not ready within 300 ms (last: no matching line)');
  });
  it('cancels the alternative of an `any` group that lost', async () => {
    const pending = pendingProbe();
    const worker = service({
      command: node(`setTimeout(() => console.log('up'), 300); setInterval(() => {}, 1000)`),
      ready: { any: [{ type: 'log', matches: /up/ }, pending.condition], timeoutMs: 5000 },
    });
    await withSession({ worker }, async () => {
      await pending.asked;
      await pending.aborted;
    });
  });

  it('cancels every condition of a group when the start is aborted', async () => {
    const first = pendingProbe();
    const second = pendingProbe();
    const worker = service({
      command: node('setInterval(() => {}, 1000)'),
      ready: { all: [first.condition, second.condition] },
    });
    const controller = new AbortController();
    const context = starting(randomUUID(), controller.signal);
    const lease = await worker.provider.acquire(worker.config, {}, context);
    lease.failed?.catch(() => {});
    try {
      const ready = expect(lease.ready({ signal: controller.signal })).rejects.toThrow('cancelled');
      await Promise.all([first.asked, second.asked]);
      controller.abort(new Error('cancelled'));
      await ready;
      await Promise.all([first.aborted, second.aborted]);
    } finally {
      await lease.release({ signal: AbortSignal.timeout(5000) });
    }
  });

  it('does not take a line that another instance printed, though both write one log', async () => {
    const worker = service({
      command: node(
        'if (process.env.SAY) console.log(process.env.SAY); setInterval(() => {}, 1000)',
      ),
      ready: { all: [{ type: 'log', matches: /up/ }], timeoutMs: 2000 },
    });
    const { signal } = new AbortController();
    const context = starting(randomUUID(), signal);
    const first = await worker.provider.acquire(worker.config, { SAY: 'up' }, context);
    first.failed?.catch(() => {});
    try {
      await first.ready({ signal });
      const second = await worker.provider.acquire(worker.config, {}, context);
      second.failed?.catch(() => {});
      try {
        await expect(second.ready({ signal })).rejects.toThrow('no matching line');
      } finally {
        await second.release({ signal: AbortSignal.timeout(5000) });
      }
    } finally {
      await first.release({ signal: AbortSignal.timeout(5000) });
    }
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

it('removes the log directory of a session with its last log, and not before', () => {
  const session = randomUUID();
  const [first, second] = [logPath(session, 'first'), logPath(session, 'second')];
  removeLog(first);
  expect(existsSync(second)).toBe(true);
  removeLog(second);
  expect(existsSync(dirname(second))).toBe(false);
});

it('ignores what a descendant outside the group writes after the release', async () => {
  const late =
    "setInterval(() => console.error('late'), 20); setTimeout(() => process.exit(), 3000)";
  const parent = `
      require('node:child_process')
        .spawn(process.execPath, ['-e', ${JSON.stringify(late)}], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] })
        .unref();
      setInterval(() => {}, 1000);
    `;
  const heard: string[] = [];
  const uncaught: unknown[] = [];
  const note = (error: unknown) => void uncaught.push(error);
  process.on('uncaughtException', note);
  try {
    const api = service({
      command: ['node', '-e', parent],
      ready: { type: 'started' },
      observe: { output: (line) => void heard.push(line) },
    });
    await withSession({ api }, async ({ outputs }) => {
      await logs({ log: outputs.api?.log ?? '' }).waitFor('late');
    });
    const after = heard.length;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(heard).toHaveLength(after);
    expect(uncaught).toEqual([]);
  } finally {
    process.off('uncaughtException', note);
  }
});
