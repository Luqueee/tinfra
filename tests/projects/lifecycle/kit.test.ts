import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { manifest, validate, workspace as compose, write } from '@tinfra/kit';
import { scratch } from '../scratch';

const workspace = fileURLToPath(new URL('../../../', import.meta.url));
let root = '';
beforeAll(() => {
  root = scratch('.tinfra-kit-');
  writeFileSync(
    join(root, 'server.cjs'),
    `require('node:http').createServer((_, res) => res.end(process.env.UP ?? 'root')).listen(Number(process.env.PORT), '127.0.0.1');`,
  );
  writeFileSync(
    join(root, 'tsconfig.json'),
    JSON.stringify({
      extends: '../../../tsconfig.base.json',
      compilerOptions: { noEmit: true, types: ['node'] },
      include: ['*.ts', '*/*.ts'],
    }),
  );
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

function typecheck(): string {
  const tsc = join(workspace, 'node_modules/.bin/tsc');
  const result = spawnSync(tsc, ['-p', join(root, 'tsconfig.json')], { encoding: 'utf8' });
  return result.status === 0 ? '' : result.stdout + result.stderr;
}

it('renders a configuration that type-checks, for every kind of binding', async () => {
  const declared = manifest
    .plan()
    .database('db-main', { engine: 'postgres', database: 'shop', isolate: 'test' })
    .database('cache', { engine: 'redis', container: { image: 'redis:7' } })
    .container('mongo', {
      image: 'mongo:7',
      endpoints: { url: { protocol: 'mongodb', port: 27017 } },
      expose: { url: 'mongodb://{address}' },
      ready: { type: 'tcp' },
    })
    .container('app', {
      build: {
        context: 'services/app',
        dockerfile: 'Dockerfile.dev',
        target: 'dev',
        args: { A: '1' },
      },
      endpoints: { address: { protocol: 'http', port: 3000 } },
      env: { MONGO: manifest.ref('mongo', 'url'), TOKEN: manifest.secret('APP_TOKEN') },
      ready: { type: 'http', path: '/health', timeoutMs: 20_000 },
    })
    .service('worker', {
      cwd: 'services/worker',
      command: ['./worker'],
      env: { CACHE: manifest.ref('cache', 'url'), APP: manifest.ref('app', 'address') },
      ready: { type: 'started', settleMs: 500 },
    });
  expect(validate(declared)).toEqual([]);
  expect((await write(declared, join(root, 'tinfra.config.ts'))).status).toBe('created');
  expect(typecheck()).toBe('');
}, 60_000);

it('renders a configuration that starts the services, wired through refs', () => {
  const declared = manifest
    .plan()
    .service('a', {
      command: [process.execPath, join(root, 'server.cjs')],
      listen: { env: 'PORT' },
      ready: { type: 'http', path: '/', timeoutMs: 10_000 },
    })
    .service('b', {
      command: [process.execPath, join(root, 'server.cjs')],
      listen: { env: 'PORT' },
      env: { UP: manifest.ref('a', 'url') },
      ready: { type: 'http', path: '/', timeoutMs: 10_000 },
    });
  const file = join(root, 'tinfra.config.ts');
  rmSync(file);
  return write(declared, file).then(() => {
    writeFileSync(
      join(root, 'run.ts'),
      `import t from './tinfra.config';
await using env = await t.start({ needs: ['a', 'b'] });
console.log(env.values.a.url);
console.log(await (await fetch(env.values.b.url)).text());
`,
    );
    expect(typecheck()).toBe('');
    const run = spawnSync('bun', ['run.ts'], { cwd: root, encoding: 'utf8', timeout: 60_000 });
    expect(run.stderr).toBe('');
    const [a = '', b = ''] = run.stdout.trim().split('\n');
    expect(a).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(b).toBe(a);
  });
}, 60_000);

it('composes two projects that each have an `api` under their own prefix', async () => {
  const api = (name: string) =>
    manifest.plan().service('api', {
      command: [process.execPath, join(root, 'server.cjs')],
      listen: { env: 'PORT' },
      env: { UP: name },
      ready: { type: 'http', path: '/', timeoutMs: 10_000 },
    });
  for (const name of ['billing', 'web']) {
    mkdirSync(join(root, name), { recursive: true });
    await write(api(name), join(root, name, 'tinfra.config.ts'));
  }
  const file = join(root, 'workspace.config.ts');
  const projects = [
    { name: 'billing', dir: 'billing' },
    { name: 'web', dir: 'web' },
  ];
  expect((await compose(projects, file)).status).toBe('created');
  writeFileSync(
    join(root, 'run-workspace.ts'),
    `import t from './workspace.config';
await using env = await t.start({ needs: ['billing-api', 'web-api'] });
console.log(await (await fetch(env.values['billing-api'].url)).text());
console.log(await (await fetch(env.values['web-api'].url)).text());
`,
  );
  expect(typecheck()).toBe('');
  const run = spawnSync('bun', ['run-workspace.ts'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 60_000,
  });
  expect(run.stderr).toBe('');
  expect(run.stdout.trim().split('\n')).toEqual(['billing', 'web']);
}, 60_000);
