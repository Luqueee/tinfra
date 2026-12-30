import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { scratch } from './scratch';

const workspace = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(workspace, 'packages/cli/dist/commands/bin.js');
let root = '';

// Users live in memory; every instance that starts records its pid.
const server = `
const http = require('node:http');
const users = new Map();
const server = http.createServer(async (req, res) => {
  const send = (status, body) => res.writeHead(status).end(JSON.stringify(body));
  if (req.url === '/health') return send(200, {});
  if (req.method === 'POST' && req.url === '/users') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const user = { id: users.size + 1, name: JSON.parse(body).name };
    users.set(user.id, user);
    return send(201, user);
  }
  const user = users.get(Number(req.url.slice('/users/'.length)));
  send(user ? 200 : 404, user ?? {});
});
server.listen(0, '127.0.0.1', () => {
  require('node:fs').appendFileSync('api.pids', process.pid + '\\n');
  console.log('TINFRA_READY http://127.0.0.1:' + server.address().port);
});
`;

const config = `
import { tinfra } from 'tinfra';
import { external, service } from 'tinfra/resources';

// The tests are declared in users.ts and need inference only reads the test files.
const project = tinfra
  .bind(
    'api',
    service({
      command: [process.execPath, 'server.cjs'],
      ready: { type: 'http', path: '/health', timeoutMs: 10_000 },
    }),
  )
  .testing({ inferNeeds: false });

export default process.env.API_URL
  ? project.with({ api: external({ url: process.env.API_URL }) })
  : project;
`;

// The one test body of every run.
const users = `
import assert from 'node:assert/strict';

export function users(test) {
  test('creates a user and reads back the persisted state', { needs: ['api'] }, async ({ api }) => {
    const created = await fetch(new URL('/users', api.url), {
      method: 'POST',
      body: JSON.stringify({ name: 'Ada' }),
    });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    const read = await fetch(new URL('/users/' + id, api.url));
    assert.deepEqual(await read.json(), { id, name: 'Ada' });
  });

  test('answers 404 for a missing user', { needs: ['api'] }, async ({ api }) => {
    assert.equal((await fetch(new URL('/users/999', api.url))).status, 404);
  });
}
`;

// An entry file only connects its runner to the body.
const runners = {
  vitest: {
    file: 'users.vitest.test.ts',
    module: 'tinfra/vitest',
    connector: 'vitest',
    passed: /Tests\s+2 passed \(2\)/,
  },
  'node:test': {
    file: 'users.node.test.ts',
    module: 'tinfra/node-test',
    connector: 'nodeTest',
    passed: /^(?:ℹ|#) pass 2$/m,
  },
};

beforeAll(() => {
  root = scratch('.tinfra-portable-');
  writeFileSync(join(root, 'server.cjs'), server);
  writeFileSync(join(root, 'tinfra.config.ts'), config);
  writeFileSync(join(root, 'users.ts'), users);
  for (const { file, module, connector } of Object.values(runners))
    writeFileSync(
      join(root, file),
      `
import { ${connector} } from '${module}';
import t from './tinfra.config.ts';
import { users } from './users.ts';

users(t.test(${connector}));
`,
    );
});

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

/**
 * Runs one entry file through the CLI; an empty `url` leaves the service to Tinfra.
 * Returns the pids of the service instances started since `api.pids` was last removed.
 */
function run(runner: keyof typeof runners, url: string) {
  const { file, passed } = runners[runner];
  const result = spawnSync('node', [cli, 'test', `--runner=${runner}`, file], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, CI: 'true', FORCE_COLOR: '0', API_URL: url },
    timeout: 45_000,
  });
  // Vitest colors its output on GitHub Actions, whatever FORCE_COLOR says.
  const output = stripVTControlCharacters(result.stdout + result.stderr);
  expect(output).toMatch(passed);
  expect(result.status, output).toBe(0);
  return readFileSync(join(root, 'api.pids'), 'utf8').trim().split('\n').map(Number);
}

/** A service that exists before the run and that Tinfra only borrows. */
async function startExternal() {
  const child = spawn('node', ['server.cjs'], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = once(child, 'exit');
  const stop = async () => {
    child.kill();
    await exited;
  };
  try {
    const lines = createInterface({ input: child.stdout });
    const line = String(await once(lines, 'line', { signal: AbortSignal.timeout(10_000) }));
    return { pid: child.pid, url: line.replace('TINFRA_READY ', ''), stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

it.each([
  ['vitest', 'owned'],
  ['vitest', 'external'],
  ['node:test', 'owned'],
  ['node:test', 'external'],
] as const)(
  'runs the same test body with %s against an %s service',
  async (runner, ownership) => {
    rmSync(join(root, 'api.pids'), { force: true });
    if (ownership === 'owned') {
      const started = run(runner, '');
      expect(started).toHaveLength(1);
      expect(() => process.kill(Number(started[0]), 0)).toThrow();
      return;
    }
    const api = await startExternal();
    try {
      expect(run(runner, api.url)).toEqual([api.pid]);
      const kept = await fetch(new URL('/users/1', api.url));
      expect(await kept.json()).toEqual({ id: 1, name: 'Ada' });
    } finally {
      await api.stop();
    }
  },
  60_000,
);
