import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { withSession } from '../../../../src/runtime/execution';
import { ref } from '../../../../src/runtime/resources';
import type { Resource } from '../../../../src/runtime/resources';
import { service } from '../../../../src/runtime/resources/processes';
import type { ServiceOptions } from '../../../../src/runtime/resources/processes';
import { freePort, port as reservedPort } from '../../../../src/runtime/resources/processes/port';
import { portInput } from '../../../../src/runtime/resources/processes/provider';

const listen = (port: string) => `
const http = require('node:http');
const port = Number(${port});
http.createServer((req, res) => res.end('port:' + port)).listen(port, '127.0.0.1');
`;

const make = () =>
  service({
    command: [process.execPath, '-e', listen('process.env.PORT')],
    listen: { env: 'PORT' },
    ready: { type: 'tcp', timeoutMs: 3000 },
  });

const marker = (file: string) => [
  process.execPath,
  '-e',
  `require('node:fs').writeFileSync(${JSON.stringify(file)}, 'started')`,
];

/** A `port` output whose number is chosen by the test, not by the runtime. */
const announced = (value: string): Resource<{ port: string }, undefined> => ({
  kind: 'port',
  config: undefined,
  inputs: {},
  provider: {
    kind: 'port',
    ownership: 'owned',
    outputs: ['port'],
    acquire: async () => ({
      outputs: { port: value },
      ready: async () => {},
      release: async () => {},
    }),
  },
});

const failureOf = async (api: Resource, port?: Resource) => {
  const error = await withSession({ api, ...(port ? { port } : {}) }, async () => {}).catch(
    (cause: unknown) => cause,
  );
  return String(error instanceof Error ? (error.cause ?? error) : error);
};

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

  it('does not rewrite any value of its environment', async () => {
    const api = service({
      command: [
        process.execPath,
        '-e',
        `require('node:http').createServer((_, res) => res.end(process.env.NOTE + process.env['tinfra.port']))
          .listen(Number(process.env.PORT), '127.0.0.1');`,
      ],
      // `tinfra.port` is a variable name like any other.
      env: { NOTE: 'keep {port} and pa$$word', 'tinfra.port': ' literal' },
      listen: { env: 'PORT' },
      ready: { type: 'http', path: '/', timeoutMs: 3000 },
    });
    await withSession({ api }, async ({ outputs }) => {
      expect(await (await fetch(outputs.api?.url ?? '')).text()).toBe(
        'keep {port} and pa$$word literal',
      );
    });
  });

  it('refuses a different value for the variable, without repeating it or spawning', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tinfra-listen-conflict-'));
    const file = join(dir, 'spawned');
    try {
      for (const port of [undefined, await freePort()]) {
        const api = service({
          command: marker(file),
          env: { PORT: 'secret-value' },
          listen: { env: 'PORT', ...(port === undefined ? {} : { port }) },
          ready: { type: 'tcp' },
        });
        const message = await failureOf(api);
        expect(message).toContain('`env` gives it another value');
        expect(message).not.toContain('secret-value');
      }
      await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('a referenced port', () => {
  it('fails before spawning when it is taken or is not a port number', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tinfra-listen-ref-'));
    const file = join(dir, 'spawned');
    const server = createServer();
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject).listen(0, '127.0.0.1', resolve);
      });
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP address');
      for (const [value, expected] of [
        [String(address.port), 'EADDRINUSE'],
        ['http://127.0.0.1:1', 'integer from 1 to 65535'],
        ['0x50', 'integer from 1 to 65535'],
        ['8e1', 'integer from 1 to 65535'],
        [' 8080 ', 'integer from 1 to 65535'],
      ] as const) {
        const port = announced(value);
        const api = service({
          command: marker(file),
          listen: { port: ref(port, 'port') },
          ready: { type: 'tcp' },
        });
        expect(await failureOf(api, port)).toContain(expected);
      }
      await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('a service with a fixed port', () => {
  it.each(['http', 'tcp'] as const)(
    'uses the fixed port for %s readiness and releases it',
    async (type) => {
      const port = await freePort();
      const api = service({
        command: [process.execPath, '-e', listen(String(port))],
        listen: { port },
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
        listen: { port },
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
  it('rejects invalid and ambiguous declarations', () => {
    const declare = (extra: object) => () => {
      // What JavaScript, or a config assembled from data, can pass despite the types.
      const options: ServiceOptions & { readonly ready: { readonly type: 'tcp' } } = Object.assign(
        { command: [process.execPath, '-e', ''], ready: { type: 'tcp' as const } },
        extra,
      );
      service(options);
    };
    for (const port of [0, -1, 65536, 1.5, NaN, '8080'])
      expect(declare({ listen: { port } })).toThrow();
    for (const listening of [
      {},
      { env: '1BAD' },
      { env: 'PORT', protocol: 'http' },
      null,
      'PORT',
      [],
      { env: null },
      { port: null },
    ])
      expect(declare({ listen: listening })).toThrow('`listen');
    expect(declare({ env: { [portInput]: '8080' } })).toThrow('no process can have');
    const url = { type: 'tinfra.ref', binding: 'db', output: 'url' };
    expect(declare({ listen: { port: url } })).toThrow('a reference to a `port` output');
    expect(declare({ port: 8080 })).toThrow('use `listen: { port }`');
    expect(declare({ listen: { env: 'PORT' }, ready: { type: 'started' } })).toThrow('HTTP or TCP');
    expect(
      declare({ listen: { env: 'PORT' }, ready: { type: 'socket', path: '{dir}/s' } }),
    ).toThrow('HTTP or TCP');
    expect(
      declare({ listen: { port: 12345 }, command: [process.execPath, '-e', '', '{port}'] }),
    ).toThrow('cannot be combined');
  });

  it('keeps a port referenced from an earlier reservation out of the config', () => {
    const reserved = reservedPort();
    const api = service({
      command: [process.execPath],
      listen: { env: 'PORT', port: ref(reserved, 'port') },
      ready: { type: 'tcp' },
    });
    expect(api.config.listen).toEqual({ env: 'PORT' });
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
        listen: { port },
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
      listen: { port },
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
      listen: { port },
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
