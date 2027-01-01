import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { inferNeeds } from '../../src/project/test-run/infer-needs';
import { launcherFor } from '../../src/project/test-run/launchers/registry';
import type { LaunchOptions } from '../../src/project/test-run/launchers/model';

const prefix =
  "import { nodeTest as runner } from 'tinfra/node-test';\nconst check = t.test(runner);\n";

it('infers binding keys, preserves lines, and excludes skipped needs', () => {
  const source =
    prefix +
    `check('one', ({ api, sql: db, 'quoted-key': value }) => {});
check.only('empty', () => {});
check.skip('legacy', { timeout: 1, needs: ['cache', 'api'] }, () => {});`;
  const result = inferNeeds(source, 'sample.test.ts');
  expect(result.needs).toEqual(['api', 'sql', 'quoted-key']);
  expect(result.code).toBe(
    prefix +
      `check('one', { needs: ["api","sql","quoted-key"] }, ({ api, sql: db, 'quoted-key': value }) => {});
check.only('empty', { needs: [] }, () => {});
check.skip('legacy', { timeout: 1, needs: ['cache', 'api'] }, () => {});`,
  );
  expect(result.code.split('\n')).toHaveLength(source.split('\n').length);
});

it('leaves unrelated runner calls unchanged', () => {
  const source = "import test from 'node:test';\ntest('native', () => {});";
  expect(inferNeeds(source, 'native.test.ts')).toEqual({ needs: [], code: source });
});

it('keeps explicit vitest registrations unchanged', () => {
  const source =
    "import { vitest } from 'tinfra/vitest';\nconst test = t.test(vitest);\ntest('legacy', { needs: ['db'] }, () => {});";
  expect(inferNeeds(source, 'legacy.test.ts')).toEqual({ needs: ['db'], code: source });
});

it('selects explicit and inferred needs from direct registrations', () => {
  const explicit =
    "import { vitest as runner } from 'tinfra/vitest';\n" +
    "t.test(runner)('explicit', { needs: ['db'] }, () => {});\n";
  const implicit =
    "t.test(runner).only('implicit', ({ api }) => {});\n" +
    "t.test(runner).skip('later', ({ cache }) => {});";
  expect(inferNeeds(explicit + implicit, 'direct.test.ts')).toEqual({
    needs: ['db', 'api'],
    code:
      explicit +
      't.test(runner).only(\'implicit\', { needs: ["api"] }, ({ api }) => {});\n' +
      't.test(runner).skip(\'later\', { needs: ["cache"] }, ({ cache }) => {});',
  });
});

it('preserves standalone use while inferring other registrations', () => {
  const source =
    prefix +
    "check('standalone', async ({ use }) => { await use('cache'); });\n" +
    "check('managed', ({ api }) => {});";
  expect(inferNeeds(source, 'mixed.test.ts')).toEqual({
    needs: ['api'],
    code:
      prefix +
      "check('standalone', async ({ use }) => { await use('cache'); });\n" +
      'check(\'managed\', { needs: ["api"] }, ({ api }) => {});',
  });
});

it('rewrites skipped callbacks without selecting their resources', () => {
  const source = prefix + "check.skip('later', ({ cache }) => {});";
  expect(inferNeeds(source, 'skip.test.ts')).toEqual({
    needs: [],
    code: prefix + 'check.skip(\'later\', { needs: ["cache"] }, ({ cache }) => {});',
  });
  expect(() =>
    inferNeeds(prefix + "check.skip('bad', ({ ...rest }) => {});", 'skip.test.ts'),
  ).toThrow('rest and computed');
});
it.each([
  ["check('rest', ({ api, ...other }) => {});", 'rest and computed'],
  ["check('computed', ({ [key]: value }) => {});", 'rest and computed'],
  ["check('dynamic', values => {});", 'object binding pattern'],
  ["check('callback', callback);", 'inline function'],
  ["check('needs', { needs: selected }, () => {});", 'literal string array'],
  ["check('spread', { needs: ['api'], ...options }, () => {});", 'spread or computed'],
  ["check.each(rows)('case', () => {});", 'only direct calls'],
  ["function nested(check) { check('native', () => {}); }", 'shadowed test identifier'],
])('rejects unsafe declarations: %s', (declaration, message) => {
  expect(() => inferNeeds(prefix + declaration, 'bad.test.ts')).toThrow(message);
});

let cwd = '';
const path = process.env['PATH'];
const bunSource = "import { bunTest } from 'tinfra/bun-test';\nconst check = t.test(bunTest);\n";
const launch = (): LaunchOptions => ({
  connection: '{}',
  outputRoot: cwd,
  signal: new AbortController().signal,
});

beforeAll(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'tinfra-process-plan-'));
  await mkdir(join(cwd, 'src'));
  await mkdir(join(cwd, 'test'));
  await mkdir(join(cwd, 'bin'));
  await mkdir(join(cwd, 'node_modules/dep'), { recursive: true });
  await writeFile(join(cwd, 'src/a.test.ts'), `${bunSource}check('one', ({ db }) => {});`);
  await writeFile(join(cwd, 'src/b_spec.ts'), `${bunSource}check('two', ({ api }) => {});`);
  await writeFile(join(cwd, 'src/plain.ts'), '');
  await writeFile(join(cwd, 'test/helper.ts'), `${bunSource}check('three', ({ cache }) => {});`);
  await writeFile(join(cwd, 'node_modules/dep/x.test.ts'), '');
  // A `bun` that records its arguments.
  await writeFile(join(cwd, 'bin/bun'), `#!/bin/sh\nprintf '%s\\n' "$@" > "${cwd}/args"\n`);
  await chmod(join(cwd, 'bin/bun'), 0o755);
  process.env['PATH'] = [join(cwd, 'bin'), path].join(delimiter);
});
afterEach(() => {
  process.env['PATH'] = [join(cwd, 'bin'), path].join(delimiter);
});
afterAll(() => {
  process.env['PATH'] = path ?? '';
  return rm(cwd, { recursive: true, force: true });
});

async function bunArgs(filters: string[]) {
  const plan = await launcherFor('bun:test').plan(cwd, filters);
  await plan.run(launch());
  await plan.close();
  const args = (await readFile(join(cwd, 'args'), 'utf8')).split('\n').filter(Boolean);
  return { needs: plan.needs, args };
}

it('plans the files bun discovers and the needs inferred from them', async () => {
  const { needs, args } = await bunArgs([]);
  expect(needs).toEqual(['db', 'api']);
  // The connection of the run and then the inferred needs.
  expect([...args.slice(0, 3), args[4]]).toEqual(['test', '--isolate', '--preload', '--preload']);
  expect(args.slice(6)).toEqual([join(cwd, 'src/a.test.ts'), join(cwd, 'src/b_spec.ts')]);
});

it('plans node files by its own patterns', async () => {
  const plan = await launcherFor('node:test').plan(cwd, []);
  expect(plan.needs).toEqual(['db', 'cache']);
  await plan.close();
});

it('plans only the given files and directories', async () => {
  const { needs, args } = await bunArgs(['src/b_spec.ts', 'test']);
  expect(needs).toEqual(['api']);
  expect(args.slice(6)).toEqual([join(cwd, 'src/b_spec.ts')]);
});

it('requires bun on the PATH before planning anything', () => {
  process.env['PATH'] = join(cwd, 'empty');
  expect(() => launcherFor('bun:test').require?.()).toThrow('Bun is required');
  // Under Bun, `node:test` needs a real Node on the PATH; under Node it is the running process.
  if (process.versions['bun'])
    expect(() => launcherFor('node:test').require?.()).toThrow('Node is required');
  else expect(launcherFor('node:test').require).toBeUndefined();
  expect(() => launcherFor('rspec')).toThrow('Unknown test runner');
});

it('lets bun load the sources with the needs inferred for test(name, fn)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tinfra-bun-loader-'));
  try {
    const stub = join(dir, 'node_modules/tinfra');
    await mkdir(stub, { recursive: true });
    await writeFile(
      join(stub, 'package.json'),
      '{"name":"tinfra","exports":{"./bun-test":"./bun-test.mjs"}}',
    );
    await writeFile(join(stub, 'bun-test.mjs'), 'export const bunTest = () => {};');
    await writeFile(
      join(dir, 'users.test.ts'),
      "import { bunTest } from 'tinfra/bun-test';\n" +
        'const t = { test: (_runner: unknown) => (...args: unknown[]) => console.log(JSON.stringify(args.slice(1, -1))) };\n' +
        "const check = t.test(bunTest);\ncheck('one', ({ db }) => {});\n",
    );
    // The real bun: the one running these tests.
    process.env['PATH'] = [join(process.execPath, '..'), path].join(delimiter);
    const plan = await launcherFor('bun:test').plan(dir, []);
    let output = '';
    await plan.run({
      ...launch(),
      onOutput: (_stream, chunk) => {
        output += chunk;
      },
    });
    await plan.close();
    expect(plan.needs).toEqual(['db']);
    expect(output).toContain('[{"needs":["db"]}]');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
