import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { testProjects } from '../../../src/project';

// Inside the repository, so that the files resolve `tinfra` as a project that installed it does.
let cwd = '';
beforeEach(async () => {
  cwd = await mkdtemp(resolve('.tinfra-runner-workers-'));
  await project();
});
afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

/** A service that records its start, and whether the connection of a run reached it. */
const server = `import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';
appendFileSync('starts', (process.env.TINFRA_CONNECTION ? 'leaked' : 'clean') + '\\n');
// \`/meet\` answers two callers at once, so that tests of two workers overlap.
const waiting = [];
const server = createServer((request, response) => {
  if (request.url !== '/meet') return response.end(String(process.pid));
  waiting.push(response);
  if (waiting.length === 2) for (const held of waiting.splice(0)) held.end('met');
});
server.listen(0, '127.0.0.1', () =>
  console.log('TINFRA_READY http://127.0.0.1:' + server.address().port));
`;

async function project() {
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(join(cwd, 'server.mjs'), server);
  // A setup of the project that loads an adapter before the run hands over its connection.
  await writeFile(join(cwd, 'setup.mjs'), "import 'tinfra/bun-test';\n");
  await writeFile(join(cwd, 'bunfig.toml'), '[test]\npreload = ["./setup.mjs"]\n');
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `import { appendFileSync } from 'node:fs';
import { ref, tinfra } from 'tinfra';
import { network, service } from 'tinfra/resources';
const api = service({
  command: [process.execPath, 'server.mjs'],
  cwd: ${JSON.stringify(cwd)},
  ready: { type: 'http', path: '/' },
});
const used = async () => (appendFileSync(${JSON.stringify(join(cwd, 'checks'))}, 'checked\\n'), true);
const noted = () => (appendFileSync(${JSON.stringify(join(cwd, 'other'))}, 'built\\n'), true);
export default tinfra
  .bind('api', api, { expect: { used, reason: 'nothing asked it' } })
  .value('other', noted, { scope: 'test' })
  .bind('net', ({ api }) => network({ services: { api: ref(api, 'url') } }));
`,
  );
}

/** A callback its test files import: its names are read from it, as the runner loaded it. */
const body = `import { appendFileSync } from 'node:fs';
export const asks = async ({ api }) => {
  appendFileSync('answers', (await (await fetch(api.url)).text()) + '\\n');
};
`;

/** Two test files of `runner`; each records which service answered it. */
async function files(entry: string, name: string) {
  const names = ['a', 'b'].map((file) => `${file}.test.mjs`);
  await writeFile(join(cwd, 'body.mjs'), body);
  for (const file of names)
    await writeFile(
      join(cwd, file),
      `import { asks } from './body.mjs';
import { ${name} } from '${entry}';
import t from './tinfra.config.ts';
const test = t.test(${name});
test('asks the service', asks);
`,
    );
  return names;
}

const lines = async (file: string) => (await readFile(join(cwd, file), 'utf8')).trim().split('\n');

const adapters = {
  vitest: ['tinfra/vitest', 'vitest'],
  'node:test': ['tinfra/node-test', 'nodeTest'],
  'bun:test': ['tinfra/bun-test', 'bunTest'],
} as const;

const runners = ['vitest', 'node:test', 'bun:test'] as const;

it.each(runners.map((runner) => [runner, ...adapters[runner]] as const))(
  'serves one service to two files of %s and checks its use once, out of the connection',
  async (runner, entry, name) => {
    await testProjects({ cwd, runner, files: await files(entry, name) });
    expect(await lines('starts')).toEqual(['clean']);
    const answers = await lines('answers');
    expect(answers).toHaveLength(2);
    expect(new Set(answers).size).toBe(1);
    expect(await lines('checks')).toHaveLength(1);
  },
  60_000,
);

it.each([
  ['node', 'tinfra/node-test', 'nodeTest', ['--test']],
  ['bun', 'tinfra/bun-test', 'bunTest', ['test']],
] as const)(
  'lets each file of `%s` own what it needs when no run started it',
  async (command, entry, name, args) => {
    const names = await files(entry, name);
    const { status, stderr } = spawnSync(command, [...args, ...names.map((file) => `./${file}`)], {
      cwd,
      encoding: 'utf8',
      timeout: 40_000,
    });
    expect(status, stderr).toBe(0);
    // Two services, so two different processes answered.
    expect(await lines('starts')).toEqual(['clean', 'clean']);
    expect(new Set(await lines('answers')).size).toBe(2);
    expect(await lines('checks')).toHaveLength(2);
  },
  60_000,
);

it.each([
  ['vitest', [resolve('node_modules/.bin/vitest'), 'run', '--root', '.', '-t', 'wanted', 'a.test']],
  ['node:test', ['node', '--test', '--test-name-pattern=wanted', './a.test.mjs']],
  ['bun:test', ['bun', 'test', '-t', 'wanted', './a.test.mjs']],
] as const)(
  'starts only what the tests that %s selects ask for',
  async (runner, [command, ...args]) => {
    const [entry, name] = adapters[runner];
    const head = `import { ${name} } from '${entry}';
import t from './tinfra.config.ts';
const test = t.test(${name});
`;
    const other = `test('left out', ({ other }) => {});\n`;
    const wanted = `test('wanted', ({ api }) => {});\n`;
    await writeFile(join(cwd, 'a.test.mjs'), head + wanted + other);
    // Left out by the file filter.
    await writeFile(join(cwd, 'b.test.mjs'), head + other.replace('left out', 'wanted'));
    const { status, stdout, stderr } = spawnSync(command, args, {
      cwd,
      encoding: 'utf8',
      timeout: 40_000,
    });
    expect(status, stdout + stderr).toBe(0);
    expect(await lines('starts')).toEqual(['clean']);
    await expect(lines('other')).rejects.toThrow('ENOENT');
  },
  60_000,
);

it('gives the network of each worker faults of its own, over one shared service', async () => {
  const names = ['503', '502'].map((status) => `${status}.test.mjs`);
  for (const [index, status] of ['503', '502'].entries())
    await writeFile(
      join(cwd, names[index] ?? ''),
      `import assert from 'node:assert/strict';
import { http } from 'tinfra/protocols';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config.ts';
t.test(vitest)('breaks its own calls only', async ({ api, net }) => {
  const meet = () => fetch(api.url + '/meet');
  await http.faults(net).respond({ status: ${status} }).always().during(async () => {
    await meet();
    assert.equal((await fetch(net.url.api)).status, ${status});
    await meet();
  });
  assert.equal((await fetch(net.url.api)).status, 200);
});
`,
    );
  await testProjects({ cwd, runner: 'vitest', files: names });
  expect(await lines('starts')).toEqual(['clean']);
}, 60_000);

it('asks for `allow` in each worker for what the project declares with `external()`', async () => {
  const billing = createServer((_, response) => response.end('paid'));
  onTestFinished(() => void billing.close());
  await once(billing.listen(0, '127.0.0.1'), 'listening');
  const address = billing.address();
  assert(typeof address === 'object' && address);
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `import { ref, tinfra } from 'tinfra';
import { http } from 'tinfra/protocols';
import { external, network } from 'tinfra/resources';
const contract = http.define({ pay: { method: 'GET', path: '/pay', responses: {} } });
const borrowed = () =>
  external({ url: 'http://127.0.0.1:${address.port}' }, { endpoints: { url: { protocol: 'http' } } });
export default tinfra
  .bind('allowed', borrowed(), { client: http.bind(contract), allow: { faults: ['pay'] } })
  .bind('plain', borrowed())
  .bind('net', ({ allowed, plain }) =>
    network({ services: { allowed: ref(allowed, 'url'), plain: ref(plain, 'url') } }));
`,
  );
  const names = ['a.test.mjs', 'b.test.mjs'];
  for (const name of names)
    await writeFile(
      join(cwd, name),
      `import assert from 'node:assert/strict';
import { http } from 'tinfra/protocols';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config.ts';
t.test(vitest)('breaks only what is allowed', async ({ net }) => {
  const call = { method: 'GET', path: '/pay', status: 503 };
  const refused = http.faults(net).respond({ ...call, service: 'plain' }).once();
  await assert.rejects(refused.during(() => {}), /"plain" is borrowed and allows no fault/);
  await http.faults(net).respond({ ...call, service: 'allowed' }).once().during(async () => {
    assert.equal((await fetch(net.url.allowed + '/pay')).status, 503);
  });
});
`,
    );
  await testProjects({ cwd, runner: 'vitest', files: names });
}, 60_000);

it('keeps the failure of the runner when what it was handed cannot be removed', async () => {
  const temporary = join(cwd, 'temporary');
  await mkdir(temporary);
  await writeFile(
    join(cwd, 'fails.test.mjs'),
    `import { chmodSync } from 'node:fs';
import { test } from 'bun:test';
test('fails', () => {
  chmodSync(${JSON.stringify(temporary)}, 0o500);
  throw new Error('failing on purpose');
});
`,
  );
  vi.stubEnv('TMPDIR', temporary);
  try {
    const run = testProjects({ cwd, runner: 'bun:test', files: ['fails.test.mjs'] });
    await expect(run).rejects.toMatchObject({
      errors: [{ message: 'bun test failed with exit code 1' }, { code: 'EACCES' }],
    });
  } finally {
    vi.unstubAllEnvs();
    await chmod(temporary, 0o700);
  }
}, 60_000);
