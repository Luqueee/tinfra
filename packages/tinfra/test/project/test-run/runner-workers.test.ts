import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
const server = createServer((_, response) => response.end(String(process.pid)));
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
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';
const api = service({
  command: [process.execPath, 'server.mjs'],
  cwd: ${JSON.stringify(cwd)},
  ready: { type: 'http', path: '/' },
});
const used = async () => (appendFileSync(${JSON.stringify(join(cwd, 'checks'))}, 'checked\\n'), true);
export default tinfra.bind('api', api, { expect: { used, reason: 'nothing asked it' } });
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

it.each([
  ['vitest', 'tinfra/vitest', 'vitest'],
  ['node:test', 'tinfra/node-test', 'nodeTest'],
  ['bun:test', 'tinfra/bun-test', 'bunTest'],
] as const)(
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
