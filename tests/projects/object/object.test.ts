import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { scratch } from '../scratch';

const workspace = fileURLToPath(new URL('../../../', import.meta.url));
const cli = join(workspace, 'packages/cli/dist/commands/bin.js');
let root = '';

const server = `
const http = require('node:http');
const server = http.createServer((req, res) => res.end(process.env.DATABASE_URL));
server.listen(0, '127.0.0.1', () => {
  require('node:fs').writeFileSync('api.pid', String(process.pid));
  console.log('TINFRA_READY http://127.0.0.1:' + server.address().port);
});
`;

// The fixture project: a borrowed database, a service that reads its URL, and a per-test value.
const config = `
import { appendFileSync } from 'node:fs';
import { tinfra, ref } from 'tinfra';
import { external, service } from 'tinfra/resources';

export default tinfra
  .bind('db', external({ url: 'postgres://staging/app' }))
  .bind('api', ({ db }) =>
    service({
      command: [process.execPath, 'server.cjs'],
      env: { DATABASE_URL: ref(db, 'url') },
      ready: { type: 'http', path: '/health', timeoutMs: 5000 },
    }),
  )
  .value(
    'repo',
    ({ db }) => ({
      url: db.url,
      async [Symbol.asyncDispose]() {
        appendFileSync('disposed.txt', 'repo\\n');
      },
    }),
    { scope: 'test', needs: ['db'] },
  );
`;

const tests = `
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('the service reads the database of the project', { needs: ['api', 'repo'] }, async ({ api, repo }) => {
  expect(await (await fetch(api.url)).text()).toBe(repo.url);
});

test('every test gets its own value', { needs: ['repo', 'db'] }, async ({ repo, db }) => {
  expect(repo.url).toBe(db.url);
});
`;

beforeAll(() => {
  root = scratch('.tinfra-object-');
  writeFileSync(join(root, 'server.cjs'), server);
  writeFileSync(join(root, 'tinfra.config.ts'), config);
  writeFileSync(join(root, 'project.test.ts'), tests);
});

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

function run(...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, CI: 'true', NO_COLOR: '1' },
    timeout: 60_000,
  });
}

it('runs tests of a tinfra project: resources in the main process, bindings in the workers', () => {
  const result = run('test');
  expect(result.stderr + result.stdout).toContain('2 passed');
  expect(result.status).toBe(0);
  expect(readFileSync(join(root, 'disposed.txt'), 'utf8')).toBe('repo\nrepo\n');
  const pid = Number(readFileSync(join(root, 'api.pid'), 'utf8'));
  expect(() => process.kill(pid, 0)).toThrow();
});

it('has nothing to generate for a tinfra project', () => {
  const result = run('generate');
  expect(result.stdout).toContain('Nothing to generate');
  expect(result.status).toBe(0);
  expect(existsSync(join(root, '.tinfra'))).toBe(false);
});

it('runs the tests with plain vitest, where each file owns what it opens', () => {
  rmSync(join(root, 'api.pid'), { force: true });
  const vitest = join(workspace, 'node_modules/vitest/vitest.mjs');
  const result = spawnSync(process.execPath, [vitest, 'run', '--root', root], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, CI: 'true', NO_COLOR: '1' },
    timeout: 60_000,
  });
  expect(result.stderr + result.stdout).toContain('2 passed');
  expect(result.status).toBe(0);
  const pid = Number(readFileSync(join(root, 'api.pid'), 'utf8'));
  expect(() => process.kill(pid, 0)).toThrow();
});
