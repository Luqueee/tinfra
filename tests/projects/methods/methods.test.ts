import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { scratch } from '../scratch';

const workspace = fileURLToPath(new URL('../../../', import.meta.url));
const cli = join(workspace, 'packages/cli/dist/commands/bin.js');
const fixture = fileURLToPath(new URL('./services/', import.meta.url));
let root = '';

beforeAll(() => {
  root = scratch('.tinfra-methods-');
  for (const file of ['app.mjs', 'server.mjs', 'resource.test.ts'])
    copyFileSync(join(fixture, `${file}.txt`), join(root, file));
});
afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

function service(id: string, method: 'GET' | 'PUT' | 'DELETE') {
  return {
    source: {
      kind: 'express' as const,
      root,
      entry: 'app.mjs',
      operation: { id, method, path: '/users/:id' },
    },
    process: {
      cwd: root,
      command: [process.execPath, 'server.mjs'],
      ready: { type: 'http' as const, path: '/health', timeoutMs: 5000 },
    },
  };
}

function run(...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, CI: 'true', NO_COLOR: '1' },
    timeout: 40_000,
  });
}

it('generates typed clients for GET, PUT and DELETE routes and calls them', () => {
  const services = {
    reader: service('getUser', 'GET'),
    writer: service('putUser', 'PUT'),
    remover: service('deleteUser', 'DELETE'),
  };
  const configure = (contracts: boolean) => {
    const imports = contracts
      ? Object.keys(services)
          .map((name) => `import { contract as ${name} } from './.tinfra/${name}/contract';`)
          .join('\n')
      : '';
    const bindings = Object.entries(services)
      .map(
        ([name, value]) =>
          `.bind('${name}', service(${JSON.stringify(value.process)}), { source: ${JSON.stringify(value.source)}${contracts ? `, contract: ${name}` : ''} })`,
      )
      .join('');
    writeFileSync(
      join(root, 'tinfra.config.ts'),
      `import { tinfra } from 'tinfra'; import { service } from 'tinfra/resources';\n${imports}\nexport default tinfra${bindings};\n`,
    );
  };
  configure(false);

  const generation = run('generate');
  expect(generation.status, generation.stdout + generation.stderr).toBe(0);
  const manifest = readFileSync(join(root, '.tinfra/reader/contract.ts'), 'utf8');
  expect(manifest).toContain('getUser');
  expect(readFileSync(join(root, '.tinfra/remover/contract.ts'), 'utf8')).toContain('deleteUser');
  configure(true);
  execFileSync(
    'node',
    [
      join(workspace, 'node_modules/typescript/bin/tsc'),
      '--ignoreConfig',
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      '--module',
      'esnext',
      '--moduleResolution',
      'bundler',
      '--target',
      'esnext',
      '--types',
      'node',
      ...Object.keys(services).map((name) => join(root, `.tinfra/${name}/contract.ts`)),
      join(root, 'resource.test.ts'),
    ],
    { cwd: root, stdio: 'inherit', timeout: 20_000 },
  );
  const execution = run('test');
  expect(execution.status, execution.stdout + execution.stderr).toBe(0);
}, 90_000);
