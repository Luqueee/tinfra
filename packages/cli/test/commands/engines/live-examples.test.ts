import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { Schema } from 'effect';
import { expect, it, vi } from 'vitest';
import type * as AddModule from '../../../src/add';
import { generateProjects } from '../../../src/commands/generate';

const consent = vi.hoisted(() => ({ questions: [] as string[] }));
vi.mock('../../../src/add', async (importOriginal) => {
  const actual = await importOriginal<typeof AddModule>();
  return {
    ...actual,
    terminal: async (question: string) => {
      consent.questions.push(question);
      return 'yes';
    },
  };
});
vi.mock('node:readline/promises', () => ({
  createInterface: () => {
    throw new Error('Consent terminal mock was not intercepted.');
  },
}));

const examples = [
  {
    directory: 'react-router-ssr',
    binding: 'routerSite',
    port: 3101,
    heading: 'Server-rendered React Router',
    button: 'app/routes/home.tsx',
    driver: 'playwright',
  },
  {
    directory: 'react-router-ssr',
    binding: 'routerSite',
    port: 3101,
    heading: 'Server-rendered React Router',
    button: 'app/routes/home.tsx',
    driver: 'puppeteer',
  },
  {
    directory: 'next-ssr',
    binding: 'site',
    port: 3100,
    heading: 'Server-rendered Next.js',
    button: 'app/greeting.tsx',
    driver: 'playwright',
  },
] as const;
type Example = (typeof examples)[number];

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done, fail) => {
    server.once('error', (error: Error) => fail(error));
    server.listen(0, '127.0.0.1', done);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No TCP address');
  await new Promise<void>((done, fail) => {
    server.close((error?: Error) => (error ? fail(error) : done()));
  });
  return address.port;
}

const decodeManifest = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Json));

function parseManifest(content: string) {
  const value = decodeManifest(JSON.parse(content));
  const scripts = decodeManifest(value.scripts);
  const dependencies = decodeManifest(value.dependencies);
  if (typeof scripts.dev !== 'string') throw new Error('Invalid SSR example manifest');
  return {
    ...value,
    scripts: { ...scripts, dev: scripts.dev },
    dependencies,
  };
}

function createConsumer(fixture: Example, port: number): string {
  const cwd = mkdtempSync(resolve('examples', '.live-consumer-'));
  const skip = new Set([
    'node_modules',
    '.tinfra',
    '.next',
    '.react-router',
    'build',
    'web-contract.json',
  ]);
  cpSync(resolve('examples', fixture.directory), cwd, {
    recursive: true,
    filter: (source) => !skip.has(basename(source)),
  });
  const require = createRequire(import.meta.url);
  const framework = fixture.directory === 'react-router-ssr' ? 'react-router' : 'next';
  mkdirSync(join(cwd, 'node_modules'));
  cpSync(
    dirname(require.resolve(`${framework}/package.json`)),
    join(cwd, 'node_modules', framework),
    {
      recursive: true,
    },
  );
  if (fixture.directory === 'react-router-ssr') {
    const resolveRouter = createRequire(require.resolve('react-router/package.json'));
    for (const dependency of ['cookie', 'set-cookie-parser']) {
      symlinkSync(
        dirname(resolveRouter.resolve(`${dependency}/package.json`)),
        join(cwd, 'node_modules', dependency),
        'dir',
      );
    }
    const router = require.resolve('@react-router/dev/package.json');
    const isbot = require.resolve('isbot', { paths: [dirname(router)] });
    symlinkSync(dirname(isbot), join(cwd, 'node_modules', 'isbot'), 'dir');
  }
  const config = join(cwd, 'tinfra.config.ts');
  const contents = readFileSync(config, 'utf8')
    .replace(
      `listen: { port: ${fixture.port} },`,
      fixture.directory === 'next-ssr'
        ? `listen: { port: ${port} }, cwd: ${JSON.stringify(cwd)},`
        : `listen: { port: ${port} },`,
    )
    .replace(
      "source: { kind: 'web', path: 'web-contract.json' }",
      `source: { kind: 'web', driver: '${fixture.driver}' }`,
    )
    .replaceAll('playwright', fixture.driver);
  writeFileSync(config, contents);
  const manifest = join(cwd, 'package.json');
  const pkg = parseManifest(readFileSync(manifest, 'utf8'));
  if (fixture.directory === 'react-router-ssr') Object.assign(pkg.dependencies, { isbot: '^5' });
  pkg.scripts.dev = pkg.scripts.dev.replace(`--port ${fixture.port}`, `--port ${port}`);
  writeFileSync(manifest, JSON.stringify(pkg));
  return cwd;
}

async function withTTY<T>(run: () => Promise<T>): Promise<T> {
  const streams = [process.stdin, process.stderr];
  const descriptors = streams.map((stream) => Object.getOwnPropertyDescriptor(stream, 'isTTY'));
  for (const stream of streams)
    Object.defineProperty(stream, 'isTTY', { configurable: true, value: true });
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

async function generateAndInspect(cwd: string, port: number): Promise<string> {
  let html: string | undefined;
  const nativeFetch = globalThis.fetch;
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const response = await nativeFetch(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === `http://127.0.0.1:${port}/` && init?.redirect === 'manual' && response.ok)
      html = await response.clone().text();
    return response;
  });
  try {
    await withTTY(() => generateProjects({ cwd, generate: true }));
    if (html === undefined) throw new Error('The live SSR response was not observed.');
    return html;
  } finally {
    fetchSpy.mockRestore();
  }
}

function writeConsumer(cwd: string, binding: string): void {
  writeFileSync(
    join(cwd, 'consumer.ts'),
    `import { vitest } from 'tinfra/vitest';\nimport type { WebClient } from 'tinfra/protocols';\nimport type { web } from './.tinfra/${binding}/web.js';\nimport t from './tinfra.config';
t.test(vitest)('consumer', { needs: ['${binding}'] }, async ({ ${binding} }) => {\n  const client = ${binding}.client as WebClient<unknown, typeof web>;\n  const page = await client.open('page-root');\n  await page.ui['element-button-greet'].click();\n});\n`,
  );
  writeFileSync(
    join(cwd, 'tsconfig.json'),
    JSON.stringify({
      extends: resolve('tsconfig.base.json'),
      compilerOptions: { noEmit: true, types: ['node'] },
      files: ['tinfra.config.ts', 'consumer.ts'],
    }),
  );
}

function checkTypes(cwd: string) {
  return spawnSync(
    process.execPath,
    [
      resolve('node_modules/typescript/bin/tsc'),
      '--project',
      join(cwd, 'tsconfig.json'),
      '--pretty',
      'false',
    ],
    { cwd, encoding: 'utf8' },
  );
}

function checkOffline(cwd: string, binding: string): void {
  const bin = join(cwd, '.check-bin');
  const marker = join(cwd, 'unexpected-start');
  mkdirSync(bin);
  writeFileSync(join(bin, 'npm'), `#!/bin/sh\nprintf x > ${JSON.stringify(marker)}\nexit 1\n`, {
    mode: 0o755,
  });
  const check = () =>
    spawnSync(
      process.execPath,
      [resolve('packages/cli/dist/commands/bin.js'), 'generate', binding, '--check'],
      { cwd, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` } },
    );
  const current = check();
  expect(current.status).toBe(1);
  expect(current.stderr).toContain('Live web evidence was not checked offline');
  const artifact = join(cwd, '.tinfra', binding, 'web.ts');
  const original = readFileSync(artifact, 'utf8');
  try {
    unlinkSync(artifact);
    const absent = check();
    expect(absent.status).toBe(1);
    expect(absent.stderr).toContain('Generated files are out of date');
    expect(absent.stderr).toContain('web.ts');
    writeFileSync(artifact, `${original}\n// Modified by consumer.\n`);
    const modified = check();
    expect(modified.status).toBe(1);
    expect(modified.stderr).toContain('modified');
    expect(readFileSync(artifact, 'utf8')).toContain('// Modified by consumer.');
  } finally {
    writeFileSync(artifact, original);
  }
  expect(existsSync(marker)).toBe(false);
}

function removeGreet(cwd: string, fixture: Example): void {
  const file = join(cwd, fixture.button);
  const source = readFileSync(file, 'utf8');
  const match = />\s*Greet\s*<\/button>/u;
  if (!match.test(source)) throw new Error('SSR example has no Greet button');
  writeFileSync(
    file,
    source.replace(match, (text) => text.replace('Greet', 'Welcome')),
  );
}

function testId(value: string) {
  return `element-testid-${value}-${createHash('sha256').update(value).digest('hex').slice(0, 12)}`;
}

function writeSsrTest(cwd: string) {
  writeFileSync(
    join(cwd, 'home.test.ts'),
    `import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import type { WebClient } from 'tinfra/protocols';
import type { web } from './.tinfra/routerSite/web.js';
import t from './tinfra.config';
t.test(vitest)('saved SSR model hydrates', { needs: ['routerSite'] }, async ({ routerSite }) => {
  const first = await (await fetch(routerSite.url)).text();
  const second = await (await fetch(routerSite.url)).text();
  const id = (html: string) => html.match(/data-testid="render-id">([^<]+)<\\/p>/)?.[1];
  expect(id(first)).toBeTruthy();
  expect(id(second)).not.toBe(id(first));
  const client = routerSite.client as WebClient<unknown, typeof web>;
  const home = await client.open('page-root');
  expect(await home.ui['${testId('render-id')}'].text()).toBeTruthy();
  await home.ui['element-textbox-your-name'].fill('Ada');
  await home.ui['element-button-greet'].click();
  await home.ui['${testId('greeting')}'].waitFor({ text: 'Hello, Ada!' });
});`,
  );
}

function assertTransferredSsr(cwd: string, fixture: Example, port: number) {
  const transferred = createConsumer(fixture, port);
  try {
    cpSync(join(cwd, '.tinfra'), join(transferred, '.tinfra'), { recursive: true });
    for (const name of [
      'discovery.json',
      'web.json',
      'web.ts',
      'tinfra-manifest.json',
    ]) {
      const content = readFileSync(join(transferred, '.tinfra', fixture.binding, name), 'utf8');
      expect(content).not.toContain(cwd);
    }
    writeConsumer(transferred, fixture.binding);
    const types = checkTypes(transferred);
    expect(types.stderr + types.stdout).toBe('');
    expect(types.status).toBe(0);
    writeSsrTest(transferred);
    const run = spawnSync(
      process.execPath,
      [resolve('packages/cli/dist/commands/bin.js'), 'test', '--runner=vitest', 'home.test.ts'],
      { cwd: transferred, encoding: 'utf8', timeout: 90_000, env: process.env },
    );
    expect(run.stderr + run.stdout).toContain(
      'Live state and application/service changes were not verified',
    );
    expect(run.status, run.stderr + run.stdout).toBe(0);
    expect(consent.questions).toHaveLength(1);
  } finally {
    rmSync(transferred, { force: true, recursive: true });
  }
}

async function assertChangedTestId(cwd: string, fixture: Example) {
  const source = join(cwd, fixture.button);
  const generated = join(cwd, '.tinfra', fixture.binding, 'web.ts');
  const original = readFileSync(source, 'utf8');
  const id = testId('render-id');
  writeFileSync(
    join(cwd, 'consumer.ts'),
    `import { vitest } from 'tinfra/vitest'; import type { WebClient } from 'tinfra/protocols'; import type { web } from './.tinfra/routerSite/web.js'; import t from './tinfra.config'; t.test(vitest)('id', { needs: ['routerSite'] }, async ({ routerSite }) => { const page = await (routerSite.client as WebClient<unknown, typeof web>).open('page-root'); await page.ui['${id}'].text(); });`,
  );
  expect(checkTypes(cwd).status).toBe(0);
  writeFileSync(
    source,
    original.replace('<main>', '<main><p data-testid="render-id">duplicate</p>'),
  );
  await withTTY(() => generateProjects({ cwd, generate: true }));
  expect(readFileSync(join(cwd, '.tinfra', fixture.binding, 'discovery.json'), 'utf8')).toContain(
    'WEB-LOCATOR-AMBIGUOUS',
  );
  expect(readFileSync(generated, 'utf8')).not.toContain(id);
  const duplicate = checkTypes(cwd);
  expect(duplicate.status).not.toBe(0);
  expect(duplicate.stderr + duplicate.stdout).toContain(id);
  writeFileSync(source, original.replace('data-testid="render-id"', ''));
  await withTTY(() => generateProjects({ cwd, generate: true }));
  expect(readFileSync(generated, 'utf8')).not.toContain(id);
  const removed = checkTypes(cwd);
  expect(removed.status).not.toBe(0);
  expect(removed.stderr + removed.stdout).toContain(id);
}

it.each(examples)(
  'generates and typechecks live $directory consumer semantics',
  async (fixture) => {
    const port = await freePort();
    const cwd = createConsumer(fixture, port);
    consent.questions.length = 0;
    try {
      const html = await generateAndInspect(cwd, port);
      expect(html).toContain(`<h1>${fixture.heading}</h1>`);
      expect(html).toContain('Greet</button>');
      expect(consent.questions).toHaveLength(1);
      expect(consent.questions[0]).toContain(`http://127.0.0.1:${port}/`);
      expect(consent.questions[0]).toContain('may download its pinned Chromium browser');
      const generated = join(cwd, '.tinfra', fixture.binding, 'web.ts');
      const first = readFileSync(generated, 'utf8');
      expect(first).toContain(fixture.heading);
      expect(first).toContain('element-button-greet');
      expect(
        readFileSync(join(cwd, '.tinfra', fixture.binding, 'discovery.json'), 'utf8'),
      ).toContain('"observed": true');
      writeConsumer(cwd, fixture.binding);
      const valid = checkTypes(cwd);
      expect(valid.stderr + valid.stdout).toBe('');
      expect(valid.status).toBe(0);
      if (fixture.directory === 'react-router-ssr') assertTransferredSsr(cwd, fixture, port);

      checkOffline(cwd, fixture.binding);
      expect(consent.questions).toHaveLength(1);
      removeGreet(cwd, fixture);
      await withTTY(() => generateProjects({ cwd, generate: true }));
      expect(consent.questions).toHaveLength(2);
      const second = readFileSync(generated, 'utf8');
      expect(second).toContain('element-button-welcome');
      expect(second).not.toContain('element-button-greet');
      const invalid = checkTypes(cwd);
      expect(invalid.status).not.toBe(0);
      expect(invalid.stdout + invalid.stderr).toContain('element-button-greet');
      if (fixture.directory === 'react-router-ssr') await assertChangedTestId(cwd, fixture);
    } finally {
      rmSync(cwd, { force: true, recursive: true });
    }
  },
  120_000,
);
