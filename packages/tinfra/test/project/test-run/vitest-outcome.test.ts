import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';
import { runTinfra } from '../../../src/project/test-run/command';

const bound = tinfra.bind('db', {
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

const project = bound.testing({ inferNeeds: false });

const passing = "it('passes', () => {});";
const failing = "it('fails', () => { throw new Error('assertion'); });";

const reporter = (body: string) => `test: { reporters: [{ onTestRunEnd() { ${body} } }] }`;
const onClose = (body: string) =>
  `plugins: [{ name: 'closing', configureVitest({ vitest }) { vitest.onClose(() => { ${body} }); } }]`;
const globalSetup = "test: { globalSetup: ['./setup.mjs'] }";

/** Runs one test file with the real Vitest; resolves to 'passed' or to what the run rejected with. */
async function run(config: string, test = passing, setup = ''): Promise<unknown> {
  const cwd = await mkdtemp(resolve('.tinfra-vitest-outcome-'));
  try {
    await writeFile(join(cwd, 'vitest.config.mjs'), `export default { ${config} };`);
    await writeFile(join(cwd, 'setup.mjs'), setup);
    await writeFile(join(cwd, 'a.test.mjs'), `import { it } from 'vitest'; ${test}`);
    return await runTinfra(project, {
      cwd,
      runner: 'vitest',
      files: ['a.test.mjs'],
      only: ['db'],
      signal: new AbortController().signal,
      outputRoot: join(cwd, '.tinfra'),
    }).then(
      () => 'passed',
      (error: unknown) => error,
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

function messages(result: unknown): string[] {
  if (!(result instanceof AggregateError))
    throw new Error(`Expected both failures: ${String(result)}`);
  return result.errors.map((error: unknown) =>
    error instanceof Error ? error.message : String(error),
  );
}

it.each(['undefined', 'null', 'false', '0', "''"])(
  'fails when a reporter or the shutdown throws %s',
  async (value) => {
    for (const config of [reporter(`throw ${value};`), onClose(`throw ${value};`)])
      expect(await run(config)).toEqual(
        expect.objectContaining({ message: `Vitest threw ${value}` }),
      );
  },
  30_000,
);

it.each([
  ['setup', 'export default () => process.exit(0);'],
  ['teardown', 'export default () => () => process.exit(0);'],
  [
    'setup after forging a passed outcome',
    'export default () => { process.send({ tinfraOutcome: [] }, () => process.exit(0)); return new Promise(() => {}); };',
  ],
])(
  'fails when Vitest exits with code 0 in its global %s',
  async (_when, setup) => {
    expect(await run(globalSetup, passing, setup)).toEqual(
      expect.objectContaining({ message: 'Vitest exited before reporting its result' }),
    );
  },
  20_000,
);

it.each(['x', '界', '😀'])(
  'fails with at most 64 KiB of message when the error repeats %s about a million times',
  async (character) => {
    const result = await run(reporter(`throw new Error('${character}'.repeat(1 << 20));`));
    if (!(result instanceof Error)) throw new Error(`Expected a failure: ${String(result)}`);
    expect(result.message).toMatch(new RegExp(`^(?:${character})+ \\(truncated\\)$`, 'u'));
    expect(Buffer.byteLength(result.message)).toBeLessThanOrEqual(65_536);
  },
  20_000,
);

it('reports the failed run first and the failed shutdown after it', async () => {
  expect(messages(await run(onClose("throw new Error('teardown');"), failing))).toEqual([
    'Vitest test run failed',
    'teardown',
  ]);
  const falsy = `${reporter('throw 0;')}, ${onClose('throw undefined;')}`;
  expect(messages(await run(falsy))).toEqual(['Vitest threw 0', 'Vitest threw undefined']);
}, 30_000);

it('passes a passing run and fails a failing test, whatever else the project sends', async () => {
  const setup = "export default () => { process.send({ error: 'not a Tinfra outcome' }); };";
  expect(await run(globalSetup, passing, setup)).toBe('passed');
  expect(await run(globalSetup, failing, setup)).toEqual(
    expect.objectContaining({ message: 'Vitest test run failed' }),
  );
}, 30_000);
