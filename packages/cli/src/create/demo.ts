import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const service = `import { createServer } from 'node:http';

createServer((_, response) => response.end('Hello, Tinfra!'))
  .listen(Number(process.env.PORT ?? 3000), '127.0.0.1');
`;

const test = `import assert from 'node:assert/strict';
import { nodeTest } from 'tinfra/node-test';
import t from './tinfra.config.ts';

const test = t.test(nodeTest);
test('greets over HTTP', { needs: ['service'] }, async ({ service }) => {
  const response = await fetch(service.url);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'Hello, Tinfra!');
});
`;

const config = `import { fileURLToPath } from 'node:url';
import { tinfra, service } from 'tinfra';

export default tinfra.bind('service', service({
  command: ['node', 'server.js'],
  cwd: fileURLToPath(new URL('./service', import.meta.url)),
  env: { PORT: '{port}' },
  ready: { type: 'tcp' },
}));
`;

async function install(
  cwd: string,
  signal: AbortSignal,
  manager: 'npm' | 'pnpm' | 'bun',
): Promise<void> {
  const command = process.env.TINFRA_PACKAGE_MANAGER_EXECUTABLE ?? manager;
  const entry = process.env.TINFRA_PACKAGE_MANAGER_ENTRY;
  const args = [
    ...(entry === undefined ? [] : [entry]),
    'install',
    '--ignore-scripts',
    ...(manager === 'npm' ? ['--no-audit', '--no-fund'] : []),
    ...(manager === 'pnpm' ? ['--ignore-workspace'] : []),
  ];
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { cwd, signal, stdio: 'inherit' });
    child.once('error', reject);
    child.once('close', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${manager} install failed with exit code ${code}`)),
    );
  });
}

async function packageVersion(): Promise<string> {
  const manifest: unknown = JSON.parse(
    await readFile(new URL('../../package.json', import.meta.url), 'utf8'),
  );
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('version' in manifest) ||
    typeof manifest.version !== 'string' ||
    manifest.version === ''
  ) {
    throw new Error('CLI package.json has no valid version');
  }
  return manifest.version;
}

async function createDirectory(parent: string): Promise<string> {
  const cwd = join(parent, 'tinfra-demo');
  try {
    await mkdir(cwd);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST')
      throw new Error(`Cannot create demo: ${cwd} already exists; nothing was overwritten`, {
        cause: error,
      });
    throw error;
  }
  return cwd;
}

/** Creates a demo without replacing any existing path, then installs its pinned dependency. */
export async function createDemo(
  parent: string,
  signal: AbortSignal,
): Promise<{ cwd: string; manager: 'npm' | 'pnpm' | 'bun' }> {
  signal.throwIfAborted();
  const version = await packageVersion();
  const cwd = await createDirectory(parent);
  const manager =
    process.env.TINFRA_PACKAGE_MANAGER === 'pnpm' || process.env.TINFRA_PACKAGE_MANAGER === 'bun'
      ? process.env.TINFRA_PACKAGE_MANAGER
      : 'npm';
  await mkdir(join(cwd, 'service'));
  const files = {
    'package.json':
      JSON.stringify(
        {
          name: 'tinfra-demo',
          private: true,
          type: 'module',
          scripts: { test: 'tinfra test --runner=node:test' },
          devDependencies: { tinfra: version },
        },
        null,
        2,
      ) + '\n',
    'service/package.json':
      JSON.stringify(
        {
          name: 'greeter',
          private: true,
          type: 'module',
          scripts: { start: 'node server.js' },
        },
        null,
        2,
      ) + '\n',
    'service/server.js': service,
    'greeting.test.ts': test,
    'tinfra.config.ts': config,
  };
  for (const [file, contents] of Object.entries(files)) {
    await writeFile(join(cwd, file), contents, { flag: 'wx' });
  }
  await install(cwd, signal, manager);
  return { cwd, manager };
}
