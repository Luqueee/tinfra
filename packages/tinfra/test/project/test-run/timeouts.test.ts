import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';
import { runTinfra } from '../../../src/project/test-run/command';

const project = tinfra.bind('db', {
  kind: 'probe',
  config: {},
  inputs: {},
  provider: {
    kind: 'probe',
    ownership: 'owned',
    outputs: ['url'],
    acquire: async () => ({
      outputs: { url: 'db' },
      ready: async () => {},
      release: async () => {},
    }),
  },
});

/** 'passed', or what the real runner printed when it failed one test file, with the files of the project's configuration. */
async function run(
  runner: string,
  test: string,
  files: Readonly<Record<string, string>> = {},
): Promise<string> {
  let output = '';
  const cwd = await mkdtemp(resolve('.tinfra-test-timeouts-'));
  try {
    for (const [name, text] of Object.entries({ ...files, 'a.test.mjs': test }))
      await writeFile(join(cwd, name), text);
    return await runTinfra(project, {
      cwd,
      runner,
      files: ['a.test.mjs'],
      only: ['db'],
      signal: new AbortController().signal,
      outputRoot: join(cwd, '.tinfra'),
      onOutput: (_, text) => {
        output += text;
      },
    }).then(
      () => 'passed',
      () => output,
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

// Real waits: what is tested is when the runner itself stops a test, which no fake clock moves.
const sleep = (ms: number) => `await new Promise((done) => setTimeout(done, ${ms}));`;
/** Longer than the 5 seconds both runners allow on their own. */
const slow = sleep(5_500);

const vitestTest = (body: string, limit = '') =>
  `import { expect, it } from 'vitest'; it('a', async ({ task }) => { ${body} }${limit});`;
const config = (test: string) => ({ 'vitest.config.mjs': `export default { test: ${test} };` });
/** Vitest reports the limit of each test on its task, which saves waiting for it. */
const limited = (ms: number) => vitestTest(`expect(task.timeout).toBe(${ms});`);

it('gives a slow Vitest test 60 seconds when the project sets no limit', async () => {
  const test = vitestTest(`expect(task.timeout).toBe(60000); ${slow}`);
  expect(await run('vitest', test)).toBe('passed');
}, 30_000);

it.each([
  ['a lower limit of the config', vitestTest(sleep(700)), config('{ testTimeout: 200 }')],
  ['the limit of one test', vitestTest(sleep(700), ', 200'), {}],
])(
  'cuts a Vitest test at %s',
  async (_, test, files) => {
    expect(await run('vitest', test, files)).toMatch(/timed out (in|after) 200ms/);
  },
  30_000,
);

it.each([
  ['a limit equal to the one of Vitest', 5_000, config('{ testTimeout: 5000 }')],
  [
    'a limit a plugin of the project sets',
    300,
    {
      'vitest.config.mjs':
        "export default { plugins: [{ name: 'own', enforce: 'post', config: { order: 'post', handler: () => ({ test: { testTimeout: 300 } }) } }] };",
    },
  ],
  ['the limit of a Vitest project', 300, config('{ projects: [{ test: { testTimeout: 300 } }] }')],
  ['the limit of Vitest for projects that set none', 5_000, config('{ projects: [{ test: {} }] }')],
  ['the limit the projects inherit', 300, config('{ testTimeout: 300, projects: [{ test: {} }] }')],
])(
  'keeps %s',
  async (_, ms, files) => {
    expect(await run('vitest', limited(ms), files)).toBe('passed');
  },
  30_000,
);

const bunTest = (body: string, { limit = '', before = '' } = {}) =>
  `import { setDefaultTimeout, test } from 'bun:test'; ${before} test('a', async () => { ${body} }${limit});`;

it('gives a slow Bun test 60 seconds when the project sets no limit', async () => {
  expect(await run('bun:test', bunTest(slow))).toBe('passed');
}, 30_000);

it.each([
  ['the limit of one test', bunTest(sleep(700), { limit: ', 200' }), {}],
  ['setDefaultTimeout of a file', bunTest(sleep(700), { before: 'setDefaultTimeout(200);' }), {}],
  [
    'setDefaultTimeout of a preload',
    bunTest(sleep(700)),
    {
      'bunfig.toml': '[test]\npreload = ["./limit.mjs"]\n',
      'limit.mjs': "import { setDefaultTimeout } from 'bun:test'; setDefaultTimeout(200);",
    },
  ],
])(
  'cuts a Bun test at %s',
  async (_, test, files) => {
    expect(await run('bun:test', test, files)).toMatch(/timed out (in|after) 200ms/);
  },
  30_000,
);
