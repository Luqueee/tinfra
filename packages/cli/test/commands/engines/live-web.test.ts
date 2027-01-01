import { createConnection } from 'node:net';
import { createServer, type Server } from 'node:http';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  watch,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve as resolvePath } from 'node:path';
import type * as AddModule from '../../../src/add';
import { afterEach, expect, it, vi } from 'vitest';
import { generateProjects } from '../../../src/commands/generate';
import { checkOffline, service, setupStaticRoutes } from './live-web-service';

const resources = resolvePath('packages/tinfra/src/infrastructure/index.ts');

// Mock only terminal input/key presses; the CLI consent gate and service/browser lifecycle remain real.
const consent = vi.hoisted(() => ({
  calls: [] as string[],
  respond: async () => 'yes',
  onCall: undefined as (() => void) | undefined,
}));
vi.mock('../../../src/add', async (importOriginal) => {
  const actual = await importOriginal<typeof AddModule>();
  return {
    ...actual,
    terminal: (question: string) => {
      consent.calls.push(question);
      consent.onCall?.();
      return consent.respond();
    },
  };
});
// Catch an import-identity regression before it can open and wait on a real terminal prompt.
vi.mock('node:readline/promises', () => ({
  createInterface: () => {
    throw new Error('Consent terminal mock was not intercepted.');
  },
}));

type Driver = 'playwright' | 'puppeteer';
type Project = { cwd: string; port: number; marker: string; requests: string };
const engines = [
  ['Playwright', 'playwright'],
  ['Puppeteer', 'puppeteer'],
] as const;
const privateValue = 'SECRET-live-value';

function project(port: number, mode = 'normal', driver: Driver = 'playwright'): Project {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-cli-live-web-'));
  const marker = join(cwd, 'service.log');
  const requests = join(cwd, 'requests.log');
  const serverFile = join(cwd, 'server.mjs');
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ type: 'module' }));
  writeFileSync(requests, '');
  writeFileSync(serverFile, service);
  const entry = resolvePath('packages/tinfra/src/index.ts');
  const command = [
    process.execPath,
    serverFile,
    String(port),
    marker,
    requests,
    mode,
    privateValue,
  ];
  writeFileSync(
    join(cwd, 'tinfra.config.ts'),
    `import { tinfra } from ${JSON.stringify(entry)}; import { service } from ${JSON.stringify(resources)}; export default tinfra.bind('site', service({ command: ${JSON.stringify(command)}, env: { TINFRA_PRIVATE: ${JSON.stringify(privateValue)} }, cwd: ${JSON.stringify(cwd)}, listen: { port: ${port} }, ready: { type: 'http', path: '/', timeoutMs: ${mode === 'fail' ? 1000 : 30_000} } }), { source: { kind: 'web', driver: ${JSON.stringify(driver)} } });`,
  );
  return { cwd, port, marker, requests };
}

function artifactSnapshot(directory: string): unknown {
  return readdirSync(directory, { withFileTypes: true })
    .toSorted((left, right) => left.name.localeCompare(right.name))
    .map((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory()
        ? [entry.name, artifactSnapshot(path)]
        : [entry.name, readFileSync(path), statSync(path, { bigint: true }).mtimeNs];
    });
}

function deferred<T>() {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (settle = resolve));
  return { promise, settle };
}

async function listen(server: Server, port = 0): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No TCP address');
  return address.port;
}

async function close(server: Server): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function isListening(port: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

async function freePort(): Promise<number> {
  const server = createServer();
  const port = await listen(server);
  await close(server);
  return port;
}

function waitForFileContent(file: string, text: string, signal: AbortSignal): Promise<void> {
  const watcher = watch(file);
  let onAbort: (() => void) | undefined;
  const pending = new Promise<void>((resolve, reject) => {
    const inspect = () => {
      if (readFileSync(file, 'utf8').includes(text)) resolve();
    };
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    watcher.on('error', reject);
    watcher.on('change', inspect);
    inspect();
  });
  return pending.finally(() => {
    watcher.close();
    if (onAbort) signal.removeEventListener('abort', onAbort);
  });
}

async function withTTY<T>(run: () => Promise<T>, interactive = true): Promise<T> {
  const streams = [process.stdin, process.stderr];
  const descriptors = streams.map((stream) => Object.getOwnPropertyDescriptor(stream, 'isTTY'));
  for (const stream of streams)
    Object.defineProperty(stream, 'isTTY', { configurable: true, value: interactive });
  try {
    return await run();
  } finally {
    streams.forEach((stream, index) => {
      const descriptor = descriptors[index];
      if (descriptor) Object.defineProperty(stream, 'isTTY', descriptor);
      else Reflect.deleteProperty(stream, 'isTTY');
    });
  }
}

afterEach(() => {
  consent.calls.length = 0;
  consent.respond = async () => 'yes';
  consent.onCall = undefined;
});

it.each(engines)(
  'consents before starting, observes with %s, filters AX and checks offline',
  async (_name, driver) => {
    const port = await freePort();
    const fixture = project(port, 'normal', driver);
    setupStaticRoutes(fixture.cwd);
    const controller = new AbortController();
    const prompted = deferred<void>();
    const permission = deferred<string>();
    let generation: Promise<unknown> | undefined;
    try {
      consent.onCall = () => prompted.settle();
      consent.respond = () => permission.promise;
      const running = withTTY(() =>
        generateProjects({ cwd: fixture.cwd, generate: true, signal: controller.signal }),
      );
      generation = running;
      await Promise.race([
        prompted.promise,
        running.then(
          () => {
            throw new Error('Generation completed without asking for consent.');
          },
          (error: unknown) => {
            throw error;
          },
        ),
      ]);
      const prompt = consent.calls[0] ?? '';
      expect(prompt).toContain(
        `Command: ${JSON.stringify([process.execPath, join(fixture.cwd, 'server.mjs'), String(port), fixture.marker, fixture.requests, 'normal', '[protected]'])}`,
      );
      expect(prompt).toContain(`Working directory: ${fixture.cwd}`);
      expect(prompt).toContain(`Fixed port: ${port}`);
      expect(prompt).toContain(`Target: http://127.0.0.1:${port}/`);
      expect(prompt).toContain('Deadline and limits:');
      expect(prompt).toContain('Effects and privacy:');
      expect(prompt).toContain('may download its pinned Chromium browser');
      expect(prompt).toContain('native AX data');
      expect(prompt).toContain('identity are not guaranteed in other states or later');
      expect(prompt).not.toContain('PRIVATE_VALUE');
      expect(prompt).not.toContain(privateValue);
      expect(existsSync(fixture.marker)).toBe(false);
      expect(await isListening(port)).toBe(false);

      permission.settle('yes');
      await expect(running).resolves.toMatchObject([
        { project: 'site' },
        { project: 'project view' },
      ]);
      expect(await isListening(port)).toBe(false);
      const output = readFileSync(join(fixture.cwd, '.tinfra', 'site', 'web.ts'), 'utf8');
      expect(output).toContain('"element-button-public-control"');
      expect(output).toContain('"element-button-computed-action"');
      expect(output).toContain('"exact": true');
      expect(output).not.toContain('wrong name');
      expect(output).not.toContain('PRIVATE_AX_LABEL');
      expect(output).not.toContain('PRIVATE_VALUE');
      expect(output).not.toContain(privateValue);
      expect(
        readFileSync(join(fixture.cwd, '.tinfra', 'site', 'discovery.json'), 'utf8'),
      ).not.toContain(privateValue);

      const starts = readFileSync(fixture.marker, 'utf8');
      const requests = readFileSync(fixture.requests, 'utf8');
      expect(starts).toContain('listening');
      expect(starts).toContain('argument-preserved');
      expect(requests).not.toContain(privateValue);
      const artifacts = artifactSnapshot(join(fixture.cwd, '.tinfra', 'site'));
      const check = checkOffline(fixture.cwd);
      expect(check.status).toBe(1);
      expect(check.stderr).toContain('Live web evidence was not checked offline');
      expect(artifactSnapshot(join(fixture.cwd, '.tinfra', 'site'))).toEqual(artifacts);
      rmSync(join(fixture.cwd, 'app', 'page.tsx'));
      const incomplete = checkOffline(fixture.cwd);
      expect(incomplete.status).toBe(1);
      expect(incomplete.stderr).toContain('Generated files are out of date');
      expect(artifactSnapshot(join(fixture.cwd, '.tinfra', 'site'))).toEqual(artifacts);
      expect(consent.calls).toHaveLength(1);
      expect(readFileSync(fixture.marker, 'utf8')).toBe(starts);
      expect(readFileSync(fixture.requests, 'utf8')).toBe(requests);
      expect(await isListening(port)).toBe(false);
    } finally {
      permission.settle('no');
      controller.abort();
      await generation?.catch(() => undefined);
      rmSync(fixture.cwd, { force: true, recursive: true });
    }
  },
  30_000,
);

it.each(
  engines.flatMap(([name, driver]) =>
    [true, false].map((interactive) => ({ name, driver, interactive })),
  ),
)(
  'starts no service or $name provisioning when consent is declined or unavailable (TTY: $interactive)',
  async ({ driver, interactive }) => {
    const port = await freePort();
    const fixture = project(port, 'normal', driver);
    vi.stubEnv('XDG_CACHE_HOME', join(fixture.cwd, 'cache'));
    consent.respond = async () => 'no';
    try {
      await expect(
        withTTY(() => generateProjects({ cwd: fixture.cwd, generate: true }), interactive),
      ).rejects.toThrow(interactive ? /consent/i : /explicit terminal consent/i);
      expect(consent.calls).toHaveLength(interactive ? 1 : 0);
      expect(existsSync(fixture.marker)).toBe(false);
      expect(existsSync(join(fixture.cwd, 'cache', 'tinfra', 'chromium'))).toBe(false);
      expect(await isListening(port)).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      rmSync(fixture.cwd, { force: true, recursive: true });
    }
  },
  30_000,
);

it('releases the configured process when readiness fails', async () => {
  const port = await freePort();
  const fixture = project(port, 'fail');
  try {
    await expect(
      withTTY(() => generateProjects({ cwd: fixture.cwd, generate: true })),
    ).rejects.toThrow();
    expect(readFileSync(fixture.marker, 'utf8')).toContain('listening');
    expect(await isListening(port)).toBe(false);
  } finally {
    rmSync(fixture.cwd, { force: true, recursive: true });
  }
}, 30_000);

it('fails closed on an occupied configured port instead of observing its existing owner', async () => {
  let requests = 0;
  const owner = createServer((_request, response) => {
    requests += 1;
    response.end('not the configured Tinfra service');
  });
  const port = await listen(owner);
  const fixture = project(port);
  const controller = new AbortController();
  try {
    await expect(
      withTTY(() =>
        generateProjects({ cwd: fixture.cwd, generate: true, signal: controller.signal }),
      ),
    ).rejects.toThrow();
    expect(consent.calls).toHaveLength(1);
    expect(requests).toBe(0);
    expect(await isListening(port)).toBe(true);
    if (existsSync(fixture.marker))
      expect(readFileSync(fixture.marker, 'utf8')).not.toContain('listening');
  } finally {
    controller.abort();
    await close(owner);
    rmSync(fixture.cwd, { force: true, recursive: true });
  }
}, 30_000);

it.each(engines)(
  'closes the configured service when %s navigation is cancelled',
  async (_name, driver) => {
    const port = await freePort();
    const fixture = project(port, 'slow', driver);
    const controller = new AbortController();
    let generation: Promise<unknown> | undefined;
    try {
      const running = withTTY(() =>
        generateProjects({ cwd: fixture.cwd, generate: true, signal: controller.signal }),
      );
      generation = running;
      await Promise.race([
        waitForFileContent(fixture.requests, '/slow', controller.signal),
        running.then(
          () => {
            throw new Error('Generation ended before the slow page was requested.');
          },
          (error: unknown) => {
            throw error;
          },
        ),
      ]);
      controller.abort(new Error('test cancellation'));
      await expect(running).rejects.toBeDefined();
      expect(await isListening(port)).toBe(false);
      expect(readFileSync(fixture.marker, 'utf8')).toContain('listening');
    } finally {
      controller.abort();
      await generation?.catch(() => undefined);
      rmSync(fixture.cwd, { force: true, recursive: true });
    }
  },
  30_000,
);

it('generates observed controls and closes the service with a stalled image', async () => {
  const port = await freePort();
  const fixture = project(port, 'pending-image');
  const controller = new AbortController();
  try {
    await withTTY(() =>
      generateProjects({ cwd: fixture.cwd, generate: true, signal: controller.signal }),
    );
    expect(readFileSync(fixture.requests, 'utf8')).toContain('/pending-image');
    expect(readFileSync(join(fixture.cwd, '.tinfra', 'site', 'web.ts'), 'utf8')).toContain(
      '"element-button-available-now"',
    );
    expect(await isListening(port)).toBe(false);
  } finally {
    controller.abort();
    rmSync(fixture.cwd, { force: true, recursive: true });
  }
}, 20_000);

it('closes the configured service when the observation deadline expires', async () => {
  const port = await freePort();
  const fixture = project(port, 'slow');
  const controller = new AbortController();
  let generation: Promise<unknown> | undefined;
  try {
    const running = withTTY(() =>
      generateProjects({ cwd: fixture.cwd, generate: true, signal: controller.signal }),
    );
    generation = running;
    await Promise.race([
      waitForFileContent(fixture.requests, '/slow', controller.signal),
      running.then(
        () => {
          throw new Error('Generation ended before the slow page was requested.');
        },
        (error: unknown) => {
          throw error;
        },
      ),
    ]);
    await running;
    expect(await isListening(port)).toBe(false);
    expect(readFileSync(fixture.marker, 'utf8')).toContain('listening');
  } finally {
    controller.abort();
    await generation?.catch(() => undefined);
    rmSync(fixture.cwd, { force: true, recursive: true });
  }
}, 45_000);
