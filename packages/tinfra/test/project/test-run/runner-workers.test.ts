import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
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
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';
export default tinfra.bind('api', service({
  command: [process.execPath, 'server.mjs'],
  cwd: ${JSON.stringify(cwd)},
  ready: { type: 'http', path: '/' },
}));
`,
  );
}

/** Two test files of `runner`; each records which service answered it. */
async function files(entry: string, name: string) {
  const names = ['a', 'b'].map((file) => `${file}.test.mjs`);
  for (const file of names)
    await writeFile(
      join(cwd, file),
      `import { appendFileSync } from 'node:fs';
import { ${name} } from '${entry}';
import t from './tinfra.config.ts';
const test = t.test(${name});
test('asks the service', { needs: ['api'] }, async ({ api }) => {
  appendFileSync('answers', (await (await fetch(api.url)).text()) + '\\n');
});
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
  'serves one service to two files of %s, which never see the connection in it',
  async (runner, entry, name) => {
    await testProjects({ cwd, runner, files: await files(entry, name) });
    expect(await lines('starts')).toEqual(['clean']);
    const answers = await lines('answers');
    expect(answers).toHaveLength(2);
    expect(new Set(answers).size).toBe(1);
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
    expect(await lines('answers')).toHaveLength(2);
  },
  60_000,
);
