import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ProjectError } from '../../errors';
import { install } from './install';
import type { DemoManager, DemoOptions, DemoResult } from './types';

const service = `import { createServer } from 'node:http';

createServer((_, response) => response.end('Hello, Tinfra!'))
  .listen(Number(process.env.PORT ?? 3000), '127.0.0.1');
`;

const test = `import assert from 'node:assert/strict';
import { nodeTest } from 'tinfra/node-test';
import t from './tinfra.config.ts';

const test = t.test(nodeTest);
test('greets over HTTP', async ({ service }) => {
  const response = await fetch(service.url);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'Hello, Tinfra!');
});
`;

const config = `import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';

export default tinfra.bind('service', service({
  command: ['node', 'server.js'],
  cwd: fileURLToPath(new URL('./service', import.meta.url)),
  env: { PORT: '{port}' },
  ready: { type: 'tcp' },
}));
`;

function json(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n';
}

function demoFiles(version: string): Readonly<Record<string, string>> {
  return {
    'package.json': json({
      name: 'tinfra-demo',
      private: true,
      type: 'module',
      scripts: { test: 'tinfra test --runner=node:test' },
      devDependencies: { tinfra: version },
    }),
    'service/package.json': json({
      name: 'greeter',
      private: true,
      type: 'module',
      scripts: { start: 'node server.js' },
    }),
    'service/server.js': service,
    'greeting.test.ts': test,
    'tinfra.config.ts': config,
  };
}

async function packageVersion(): Promise<string> {
  // From the package entry: this file's own depth changes when it is bundled.
  const file = new URL('../package.json', import.meta.resolve('tinfra'));
  const manifest: unknown = JSON.parse(await readFile(file, 'utf8'));
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('version' in manifest) ||
    typeof manifest.version !== 'string' ||
    manifest.version === ''
  ) {
    throw new Error('tinfra package.json has no valid version');
  }
  return manifest.version;
}

async function createDirectory(parent: string): Promise<string> {
  const cwd = join(parent, 'tinfra-demo');
  try {
    await mkdir(cwd);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST')
      throw new ProjectError(
        'demo_exists',
        `Cannot create demo: ${cwd} already exists; nothing was overwritten`,
        'Remove it or choose another parent directory',
        { cause: error },
      );
    throw error;
  }
  return cwd;
}

/** Writes the demo's files in a new directory and returns it. */
async function writeDemo(parent: string, signal: AbortSignal | undefined): Promise<string> {
  signal?.throwIfAborted();
  const files = demoFiles(await packageVersion());
  signal?.throwIfAborted();
  const cwd = await createDirectory(parent);
  signal?.throwIfAborted();
  await mkdir(join(cwd, 'service'));
  for (const [file, contents] of Object.entries(files)) {
    signal?.throwIfAborted();
    await writeFile(join(cwd, file), contents, { flag: 'wx' });
  }
  signal?.throwIfAborted();
  return cwd;
}

/**
 * Creates `tinfra-demo` under `cwd` without replacing any existing path, then installs its pinned
 * dependency. It does not run the demo's test.
 *
 * @throws {ProjectError} `demo_exists` or `install_failed`.
 */
export async function createDemo(options: DemoOptions = {}): Promise<DemoResult> {
  const { signal, onOutput } = options;
  const manager: DemoManager = options.manager ?? 'npm';
  const cwd = await writeDemo(options.cwd ?? process.cwd(), signal);
  await install({
    cwd,
    manager,
    command: options.command ?? [manager],
    ...(signal === undefined ? {} : { signal }),
    ...(onOutput === undefined ? {} : { onOutput }),
  });
  return { cwd, manager };
}
