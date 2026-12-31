import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { withSession } from '../../../../src/runtime/execution';
import { service } from '../../../../src/runtime/resources/processes';
import { freePort } from '../../../../src/runtime/resources/processes/port';

const listen = (port: string) => `
const http = require('node:http');
const port = Number(${port});
http.createServer((req, res) => res.end('port:' + port)).listen(port, '127.0.0.1');
`;

const make = () =>
  service({
    command: [process.execPath, '-e', listen('process.env.PORT')],
    env: { PORT: '{port}' },
    ready: { type: 'tcp', timeoutMs: 3000 },
  });

const worker = (script: string, settleMs: number) =>
  service({ command: [process.execPath, '-e', script], ready: { type: 'started', settleMs } });

describe('a service given a port', () => {
  it('receives it as an argument and needs no announcement', async () => {
    const api = service({
      command: [process.execPath, '-e', listen('process.argv[1]'), '{port}'],
      ready: { type: 'http', path: '/', timeoutMs: 3000 },
    });
    await withSession({ api }, async (session) => {
      const url = session.outputs.api?.url ?? '';
      expect(await (await fetch(url)).text()).toBe(`port:${new URL(url).port}`);
    });
  });

  it('receives it in the environment, and two services get different ports', async () => {
    await withSession({ a: make(), b: make() }, async (session) => {
      const urls = [session.outputs.a?.url, session.outputs.b?.url];
      expect(new Set(urls).size).toBe(2);
      for (const url of urls) expect(await (await fetch(url ?? '')).text()).toMatch(/^port:\d+$/);
    });
  });
});

describe('a service with a fixed port', () => {
  it.each(['http', 'tcp'] as const)(
    'uses the fixed port for %s readiness and releases it',
    async (type) => {
      const port = await freePort();
      const api = service({
        command: [process.execPath, '-e', listen(String(port))],
        port,
        ready: type === 'http' ? { type, path: '/', timeoutMs: 3000 } : { type, timeoutMs: 3000 },
      });
      await withSession({ api }, async ({ outputs }) => {
        expect(outputs.api?.url).toBe(`http://127.0.0.1:${port}`);
        expect(await (await fetch(outputs.api?.url ?? '')).text()).toBe(`port:${port}`);
      });
      const server = createServer();
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject).listen(port, '127.0.0.1', () => server.close(() => resolve()));
      });
    },
  );

  it('rejects an occupied port without starting a child or disturbing the listener', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tinfra-fixed-port-'));
    const file = join(dir, 'spawned');
    const server = createServer((_req, res) => res.end('foreign'));
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject).listen(0, '127.0.0.1', resolve);
      });
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP address');
      const port = address.port;
      const api = service({
        command: [
          process.execPath,
          '-e',
          `require('node:fs').writeFileSync(${JSON.stringify(file)}, 'started')`,
        ],
        port,
        ready: { type: 'tcp', timeoutMs: 3000 },
      });
      const error = await withSession({ api }, async () => {}).catch((cause: unknown) => cause);
      expect(error instanceof Error ? error.cause : error).toMatchObject({ code: 'EADDRINUSE' });
      await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await (await fetch(`http://127.0.0.1:${port}`)).text()).toBe('foreign');
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('fixed-port validation and cancellation before spawn', () => {
  it('rejects invalid and ambiguous fixed ports before spawning', async () => {
    for (const port of [0, -1, 65536, 1.5, NaN]) {
      const api = service({ command: [process.execPath, '-e', ''], port, ready: { type: 'tcp' } });
      const error = await withSession({ api }, async () => {}).catch((cause: unknown) => cause);
      expect(String(error instanceof Error ? error.cause : error)).toContain(
        'integer from 1 to 65535',
      );
    }
    const api = service({
      command: [process.execPath, '-e', '', '{port}'],
      port: 12345,
      ready: { type: 'tcp' },
    });
    const error = await withSession({ api }, async () => {}).catch((cause: unknown) => cause);
    expect(String(error instanceof Error ? error.cause : error)).toContain('cannot be combined');
    const backgroundWorker = service({
      command: [process.execPath, '-e', ''],
      port: 12345,
      ready: { type: 'started' },
    });
    const workerError = await withSession({ worker: backgroundWorker }, async () => {}).catch(
      (cause: unknown) => cause,
    );
    expect(String(workerError instanceof Error ? workerError.cause : workerError)).toContain(
      'requires HTTP or TCP',
    );
  });

  it('does not spawn when cancelled after the fixed-port check', async () => {
    const port = await freePort();
    const controller = new AbortController();
    const dir = await mkdtemp(join(tmpdir(), 'tinfra-fixed-cancel-'));
    const file = join(dir, 'spawned');
    try {
      const api = service({
        command: [
          process.execPath,
          '-e',
          `require('node:fs').writeFileSync(${JSON.stringify(file)}, 'started')`,
        ],
        port,
        ready: { type: 'tcp' },
        observe: { port: () => controller.abort(new Error('cancelled')) },
      });
      await expect(
        withSession({ api }, async () => {}, { signal: controller.signal }),
      ).rejects.toThrow();
      await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' });
      const server = createServer();
      await new Promise<void>((resolve, reject) => {
        server
          .once('error', reject)
          .listen(port, '127.0.0.1', () =>
            server.close((error) => (error ? reject(error) : resolve())),
          );
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('fixed-port lifecycle', () => {
  it('releases the child on cancellation while waiting for readiness', async () => {
    const port = await freePort();
    const controller = new AbortController();
    const api = service({
      command: [
        process.execPath,
        '-e',
        `
        require('node:http').createServer((req, res) => { res.statusCode = 503; res.end(); })
          .listen(${port}, '127.0.0.1', () => console.log('listening'));
      `,
      ],
      port,
      ready: { type: 'http', path: '/', timeoutMs: 3000 },
      observe: {
        output: (line) => {
          if (line === 'listening') controller.abort(new Error('cancelled'));
        },
      },
    });
    await expect(
      withSession({ api }, async () => {}, { signal: controller.signal }),
    ).rejects.toThrow();
    const server = createServer();
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject).listen(port, '127.0.0.1', () => server.close(() => resolve()));
    });
  });

  it('reports an early child exit instead of becoming ready', async () => {
    const port = await freePort();
    const api = service({
      command: [process.execPath, '-e', 'process.exit(3)'],
      port,
      ready: { type: 'tcp', timeoutMs: 3000 },
    });
    const error = await withSession({ api }, async () => {}).catch((cause: unknown) => cause);
    expect(String(error instanceof Error ? error.cause : error)).toContain('code 3');
  });
});

describe('a service with no port', () => {
  it('is ready once it has stayed alive, and has no url', async () => {
    await withSession({ worker: worker('setInterval(() => {}, 1000)', 100) }, async (session) => {
      expect(Object.keys(session.outputs.worker ?? {})).toEqual(['log']);
    });
  });

  it('fails with its exit status when it exits first', async () => {
    const error = await withSession(
      { worker: worker('process.exit(3)', 3000) },
      async () => {},
    ).catch((cause: unknown) => cause);
    expect(String(error instanceof Error ? error.cause : error)).toContain('code 3');
  });
});
