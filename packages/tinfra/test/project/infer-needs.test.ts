import { expect, it } from 'vitest';
import { inferNeeds } from '../../src/project/test-run/infer-needs';

const prefix =
  "import { nodeTest as runner } from 'tinfra/node-test';\nconst check = lq.test(runner);\n";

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
    "import { vitest } from 'tinfra/vitest';\nconst test = lq.test(vitest);\ntest('legacy', { needs: ['db'] }, () => {});";
  expect(inferNeeds(source, 'legacy.test.ts')).toEqual({ needs: ['db'], code: source });
});

it('selects explicit and inferred needs from direct registrations', () => {
  const explicit =
    "import { vitest as runner } from 'tinfra/vitest';\n" +
    "lq.test(runner)('explicit', { needs: ['db'] }, () => {});\n";
  const implicit =
    "lq.test(runner).only('implicit', ({ api }) => {});\n" +
    "lq.test(runner).skip('later', ({ cache }) => {});";
  expect(inferNeeds(explicit + implicit, 'direct.test.ts')).toEqual({
    needs: ['db', 'api'],
    code:
      explicit +
      'lq.test(runner).only(\'implicit\', { needs: ["api"] }, ({ api }) => {});\n' +
      'lq.test(runner).skip(\'later\', { needs: ["cache"] }, ({ cache }) => {});',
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

it('recognizes the Bun adapter', () => {
  const source =
    "import { bunTest } from 'tinfra/bun';\nconst check = lq.test(bunTest);\ncheck('one', ({ api }) => {});";
  expect(inferNeeds(source, 'sample.test.ts').needs).toEqual(['api']);
});
