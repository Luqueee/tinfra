import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { scratch } from '../scratch';

const workspace = fileURLToPath(new URL('../../../', import.meta.url));
const cli = join(workspace, 'packages/cli/dist/commands/bin.js');
const fixture = fileURLToPath(new URL('./gin-services/', import.meta.url));
const app = fileURLToPath(new URL('./gin-app/', import.meta.url));
let root = '';
let goBin = '';

function buildGo(cwd: string, binary: string, target: string): void {
  execFileSync('go', ['build', '-mod=readonly', '-o', binary, target], {
    cwd,
    stdio: 'inherit',
    timeout: 60_000,
  });
}

beforeAll(() => {
  goBin = join(execFileSync('go', ['env', 'GOROOT'], { encoding: 'utf8' }).trim(), 'bin');
  root = scratch('.tinfra-methods-gin-');
  buildGo(
    join(workspace, 'packages/tinfra/analyzer'),
    join(root, 'analyzer'),
    './cmd/tinfra-go-discovery',
  );
  buildGo(app, join(root, 'server'), '.');
  copyFileSync(join(fixture, 'resource.test.ts.txt'), join(root, 'resource.test.ts'));
}, 120_000);
afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

function run(...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${goBin}:${process.env.PATH ?? ''}`, CI: 'true', NO_COLOR: '1' },
    timeout: 60_000,
  });
}

it('generates typed clients for Gin routes with binding rules and basic auth and calls them', () => {
  const config = {
    projects: {
      'methods-gin': {
        include: ['resource.test.ts'],
        services: {
          api: {
            source: {
              kind: 'gin',
              root: app,
              analyzer: join(root, 'analyzer'),
              operations: [
                { id: 'getUser', method: 'GET', path: '/users/:id' },
                { id: 'createUser', method: 'POST', path: '/users' },
                { id: 'putUser', method: 'PUT', path: '/users/:id' },
                { id: 'deleteUser', method: 'DELETE', path: '/users/:id' },
                { id: 'stats', method: 'GET', path: '/admin/stats' },
              ],
            },
            process: {
              cwd: root,
              command: [join(root, 'server')],
              ready: { type: 'http', path: '/health', timeoutMs: 5000 },
            },
          },
        },
      },
    },
  };
  const api = config.projects['methods-gin'].services.api;
  const configure = (contract: boolean) =>
    writeFileSync(
      join(root, 'tinfra.config.ts'),
      `import { tinfra } from 'tinfra'; import { service } from 'tinfra/resources';\n${contract ? "import { contract } from './.tinfra/api/contract';" : ''}\nexport default tinfra.bind('api', service(${JSON.stringify(api.process)}), { source: ${JSON.stringify(api.source)}${contract ? ', contract' : ''} });\n`,
    );
  configure(false);
  const generation = run('generate');
  expect(generation.status, generation.stdout + generation.stderr).toBe(0);
  const manifest = readFileSync(join(root, '.tinfra/api/contract.ts'), 'utf8');
  expect(manifest).toContain('getUser');
  expect(manifest).toContain('deleteUser');
  configure(true);
  expect(manifest).toContain('"minLength":3');
  expect(manifest).toContain('"Authorization"');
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
      join(root, '.tinfra/api/contract.ts'),
      join(root, 'resource.test.ts'),
    ],
    { cwd: root, stdio: 'inherit', timeout: 20_000 },
  );
  const execution = run('test');
  expect(execution.status, execution.stdout + execution.stderr).toBe(0);
}, 120_000);
