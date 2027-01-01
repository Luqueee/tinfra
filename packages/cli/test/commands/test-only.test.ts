import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, delimiter, join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { testProjects } from 'tinfra/project';
import { main } from '../../src/commands/main';

let cwd = '';
const acquired = (name: string) => existsSync(join(cwd, `acquired-${name}`));
const run = (only: string[]) =>
  testProjects({ cwd, runner: 'node:test', files: ['noop.test.mjs'], only });

beforeAll(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'tinfra-test-only-'));
  const entry = JSON.stringify(resolve('packages/tinfra/src/index.ts'));
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(join(cwd, 'noop.test.mjs'), '');
  for (const name of ['b.spec.ts', 'fail.test.ts']) await writeFile(join(cwd, name), '');
  await writeFile(
    join(cwd, 'a.test.ts'),
    `import { bunTest } from 'tinfra/bun-test';
import t from './tinfra.config';
const test = t.test(bunTest);
test('reads the api', async ({ api }) => {});
`,
  );
  // Each resource leaves a marker file when it is acquired; `api` depends on `db`.
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tinfra, ref } from ${entry};
const dir = ${JSON.stringify(cwd)};
const owned = (name, inputs = {}) => ({
  kind: 'probe', config: {}, inputs,
  provider: { kind: 'probe', ownership: 'owned', outputs: ['url'],
    acquire: async () => {
      writeFileSync(join(dir, 'acquired-' + name), '');
      return { outputs: { url: name }, ready: async () => {}, release: async () => {} };
    } },
});
export default tinfra
  .bind('db', owned('db'))
  .bind('cache', owned('cache'))
  .bind('api', ({ db }) => owned('api', { DB: ref(db, 'url') }));
`,
  );
});
const path = process.env['PATH'];
const directory = process.cwd();
const signal = new AbortController().signal;
afterEach(async () => {
  process.env['PATH'] = path ?? '';
  process.chdir(directory);
  for (const name of ['db', 'cache', 'api']) {
    await rm(join(cwd, `acquired-${name}`), { force: true });
  }
});
afterAll(async () => {
  if (cwd) await rm(cwd, { recursive: true, force: true });
});

it('rejects unknown names and starts nothing that no test asks for', async () => {
  await expect(run(['missing'])).rejects.toThrow('missing');
  await run(['api']);
  expect(['db', 'cache', 'api'].some(acquired)).toBe(false);
});

// A `bun` that records how it was started and exits 3 when an argument contains "fail".
async function fakeBun() {
  const bin = join(cwd, 'bin');
  await mkdir(bin, { recursive: true });
  await writeFile(
    join(bin, 'bun'),
    `#!/bin/sh
{ printf '%s\\n' "$@"; echo "CONNECTION=\${TINFRA_CONNECTION:-none}"; cat "$5"; echo; echo "CWD=$(pwd)"; } > "${cwd}/call"
case "$*" in *fail*) exit 3;; esac
`,
  );
  await chmod(join(bin, 'bun'), 0o755);
  process.env['PATH'] = [bin, path].join(delimiter);
}

it('runs bun test isolated over the matched files', async () => {
  await fakeBun();
  // `a.test` names no file: like `bun test`, it selects the test files whose path contains it.
  await testProjects({
    cwd,
    runner: 'bun:test',
    files: ['a.test', 'b.spec.ts'],
    signal,
  });
  const call = (await readFile(join(cwd, 'call'), 'utf8')).split('\n');
  expect(call.slice(0, 4)).toEqual(['test', '--isolate', '--timeout=60000', '--preload']);
  expect(call.slice(5, 7).map((file) => basename(file))).toEqual(['a.test.ts', 'b.spec.ts']);
  // What a test starts inherits the environment of `bun test`: the connection comes in a preload.
  expect(call).toContain('CONNECTION=none');
  expect(
    call.some((line) => line.startsWith("globalThis[Symbol.for('tinfra.connection')] = ")),
  ).toBe(true);
  expect(call.some((line) => line.startsWith('CWD=') && line.endsWith(basename(cwd)))).toBe(true);
  expect(['db', 'cache', 'api'].some(acquired)).toBe(false);
});

it('passes the exit status of bun test on', async () => {
  await fakeBun();
  await expect(
    testProjects({ cwd, runner: 'bun:test', files: ['fail.test.ts'], signal }),
  ).rejects.toThrow('bun test failed with exit code 3');
});

it('fails before acquiring any resource when bun is not on the PATH', async () => {
  process.env['PATH'] = join(cwd, 'empty');
  await expect(
    testProjects({ cwd, runner: 'bun:test', files: ['a.test.ts'], signal }),
  ).rejects.toThrow('Bun is required');
  expect(['db', 'cache', 'api'].some(acquired)).toBe(false);
});

it('accepts --runner=bun:test and rejects other runners with usage listing all three', async () => {
  process.chdir(cwd);
  process.env['PATH'] = join(cwd, 'empty');
  await expect(main(['test', '--runner=bun:test'], signal)).rejects.toThrow('Bun is required');
  await expect(main(['test', '--runner=deno'], signal)).rejects.toThrow(
    '--runner=vitest|node:test|bun:test',
  );
});

/** One HTTP operation at `route`, as a source adapter reports it. */
const pingContract = (route: string) => ({
  version: 1,
  protocol: 'http',
  sources: [{ id: 'root0/api', sha256: 'a'.repeat(64) }],
  schemas: [],
  operations: [
    {
      id: 'ping',
      method: 'GET',
      path: route,
      parameters: [],
      responses: [{ status: 204 }],
      source: 'root0/api',
      pointer: '/ping',
    },
  ],
});

it('generates and checks the sources of what --only needs, and of nothing else', async () => {
  // Under the package, so the configuration and the test resolve `tinfra` as a project does.
  const project = await mkdtemp(resolve('packages/cli/.tinfra-only-'));
  const contracts = (file: string) => join(project, '.tinfra/contracts', file);
  try {
    await writeFile(join(project, 'package.json'), '{"type":"module"}');
    await writeFile(join(project, 'auth.json'), JSON.stringify(pingContract('/auth')));
    await writeFile(
      join(project, 'tinfra.config.ts'),
      `import { readFileSync } from 'node:fs';
import { ref, tinfra } from 'tinfra';
import { http } from 'tinfra/protocols';
import { external } from 'tinfra/resources';

const adapters = [{ kind: 'custom', version: '1', fingerprint: async () => undefined,
  discover: async () => ({
    contract: JSON.parse(readFileSync(new URL('auth.json', import.meta.url), 'utf8')),
    diagnostics: [],
  }) }];
const remote = external({ url: 'http://127.0.0.1:1' }, { endpoints: { url: { protocol: 'http' } } });
const bound = { source: { kind: 'custom' }, client: http.bindGenerated() };
const api = (auth) => ({
  kind: 'probe', config: {}, inputs: { AUTH: ref(auth, 'url') },
  provider: { kind: 'probe', ownership: 'owned', outputs: ['url'],
    acquire: async () => ({ outputs: { url: 'api' }, ready: async () => {}, release: async () => {} }) },
});

export default Object.assign(
  tinfra.bind('auth', remote, bound).bind('billing', remote, bound)
    .bind('api', ({ auth }) => api(auth)),
  { adapters },
);
`,
    );
    await writeFile(
      join(project, 'probe.test.mjs'),
      `import assert from 'node:assert/strict';
import { nodeTest } from 'tinfra/node-test';
import t from './tinfra.config.ts';

t.test(nodeTest)('reaches the api', async ({ api }) => assert.equal(api.url, 'api'));
`,
    );
    const options = {
      cwd: project,
      runner: 'node:test' as const,
      files: ['probe.test.mjs'],
      only: ['api'],
    };
    await testProjects({ ...options, generate: true });
    expect(existsSync(contracts('auth.mjs'))).toBe(true);
    expect(existsSync(contracts('billing.mjs'))).toBe(false);
    await writeFile(join(project, 'auth.json'), JSON.stringify(pingContract('/changed')));
    await expect(testProjects(options)).rejects.toThrow('.tinfra/contracts/auth.mjs');
  } finally {
    await rm(project, { recursive: true, force: true });
  }
}, 60_000);
