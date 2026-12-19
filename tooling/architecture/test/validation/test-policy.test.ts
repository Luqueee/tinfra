import path from 'node:path';
import { afterEach, expect, it } from 'bun:test';
import { makeDirectory, removeTree, tempDir } from './policy-fixture';
import { testPolicyDiagnostics } from '../../src/validation';
import type { Registry } from '../../src/validation';

const roots: string[] = [];
const limits = {
  maxFilesPerDirectory: 8,
  maxSubdirectories: 6,
  maxEntriesPerDirectory: 10,
  maxFeatureDepth: 4,
};
const registry: Registry = {
  version: 1,
  packages: [
    {
      name: '@example/a',
      path: 'packages/a',
      dependencies: [],
      entryPoints: ['packages/a/src/index.ts'],
      modules: [],
    },
    {
      name: '@example/b',
      path: 'packages/b',
      dependencies: [],
      entryPoints: ['packages/b/src/index.ts'],
      modules: [],
    },
  ],
  modules: [],
  externalDependencies: [],
  toolingRoots: ['tooling/check/src'],
};
async function fixture(files: Record<string, string>): Promise<string> {
  const root = await tempDir('tinfra-test-policy-');
  roots.push(root);
  for (const [file, contents] of Object.entries(files)) {
    const target = path.join(root, file);
    await makeDirectory(path.dirname(target));
    await Bun.write(target, contents);
  }
  return root;
}
afterEach(async () => {
  for (const root of roots.splice(0)) await removeTree(root);
});

it('rejects focused and conditional test selection but permits ordinary tests', async () => {
  const root = await fixture({
    'packages/a/test/example.test.ts':
      "it('runs', async () => {});\nit.only('focused', () => {});\ndescribe.skipIf(true)('skipped', () => {});",
  });
  const diagnostics = (await testPolicyDiagnostics(root, registry, limits)).filter(
    (item) => item.ruleId === 'POLICY-002',
  );
  expect(diagnostics).toEqual<unknown>([
    expect.objectContaining({ actual: 'it.only', line: 2 }),
    expect.objectContaining({ actual: 'describe.skipIf', line: 3 }),
  ]);
});

it('detects chained, aliased and literal-computed runner selection without unrelated matches', async () => {
  const root = await fixture({
    'packages/a/test/example.test.ts': [
      "import { it as check, describe as group, fit as focus } from 'vitest';",
      "import * as runner from 'vitest';",
      "import { test as unrelated } from 'other';",
      'const alias = check;',
      "check.each([[1]]).only('focused', () => {});",
      "alias['skip']('skipped', () => {});",
      "runner['test'].concurrent['runIf'](true)('conditional', () => {});",
      "group.skipIf(true).each([[1]])('conditional', () => {});",
      'const object = { it: { only() {} } }; object.it.only();',
      'unrelated.only();',
      'function local(test: { only(): void }) { test.only(); }',
      "check.each([[1]])('ordinary', () => {});",
      "focus('focused', () => {});",
      "xit('skipped', () => {});",
      "const later = focus; later('focused', () => {});",
      "runner['fit']('focused', () => {});",
    ].join('\n'),
  });
  const diagnostics = (await testPolicyDiagnostics(root, registry, limits)).filter(
    (item) => item.ruleId === 'POLICY-002',
  );
  expect(diagnostics.map((item) => item.line)).toEqual([5, 6, 7, 8, 13, 14, 15, 16]);
});

it('detects selection through local and cross-file runner aliases without flagging unrelated aliases', async () => {
  const root = await fixture({
    'packages/a/test/runners.ts': [
      "export { it as check, fit as focus } from 'vitest';",
      "export * as runner from 'vitest';",
      "export { it as unrelated } from 'other';",
    ].join('\n'),
    'packages/a/test/barrel.ts': [
      "export { check as verify, focus as focused, runner, unrelated } from './runners';",
    ].join('\n'),
    'packages/a/test/example.test.ts': [
      "import { verify, focused, runner, unrelated } from './barrel';",
      "import * as api from './barrel';",
      'const alias = verify;',
      'const namespace = runner;',
      'const { only: exclusive } = alias;',
      "alias.skip('skipped', () => {});",
      "namespace.test.only('focused', () => {});",
      "api.verify.runIf(true)('conditional', () => {});",
      "focused('focused', () => {});",
      "api.focused('focused', () => {});",
      "exclusive('focused', () => {});",
      "verify('ordinary', () => {});",
      "namespace.it('ordinary', async () => {});",
      'unrelated.only();',
      'api.unrelated.skip();',
    ].join('\n'),
  });
  const diagnostics = (await testPolicyDiagnostics(root, registry, limits)).filter(
    (item) => item.ruleId === 'POLICY-002' && item.path === 'packages/a/test/example.test.ts',
  );
  expect(diagnostics.map((item) => item.line)).toEqual([5, 6, 7, 8, 9, 10, 11]);
});

it('enforces registered test roots and counts test-d files', async () => {
  const files: Record<string, string> = {};
  for (let index = 0; index < 9; index++) files[`packages/a/typetest/case-${index}.test-d.ts`] = '';
  files['tooling/check/test/a/b/c/d/e/deep.test.ts'] = '';
  const diagnostics = await testPolicyDiagnostics(await fixture(files), registry, limits);
  expect(diagnostics).toEqual<unknown>(
    expect.arrayContaining([
      expect.objectContaining({ ruleId: 'STRUCT-001', path: 'packages/a/typetest', actual: '9' }),
      expect.objectContaining({
        ruleId: 'STRUCT-004',
        path: 'tooling/check/test/a/b/c/d/e',
        actual: '5',
      }),
    ]),
  );
});

it('enforces test policies in each root suite and colocated fixture', async () => {
  const root = await fixture({
    'tests/generation/fiber/shared-request/app/client.ts': "import 'missing-dependency';",
    'tests/projects/checkout/services/billing/client.ts': "import 'missing-dependency';",
    'tests/http/go-consumer/server/client.ts': "import 'missing-dependency';",
    'tests/distribution/compatibility.test.ts': "import 'missing-dependency';",
  });
  const diagnostics = await testPolicyDiagnostics(root, registry, limits);
  expect(
    diagnostics
      .filter((item) => item.ruleId === 'DEPS-005')
      .map((item) => item.path)
      .toSorted(),
  ).toEqual([
    'tests/distribution/compatibility.test.ts',
    'tests/generation/fiber/shared-request/app/client.ts',
    'tests/http/go-consumer/server/client.ts',
    'tests/projects/checkout/services/billing/client.ts',
  ]);
});

it('treats the bun module as a runtime builtin in tests', async () => {
  const root = await fixture({
    'packages/a/test/example.test.ts': "import { $ } from 'bun';\nexport const run = $;",
    'packages/a/src/index.ts': 'export {}',
  });
  const diagnostics = await testPolicyDiagnostics(root, registry, limits);
  expect(diagnostics.filter((item) => item.actual === 'bun')).toEqual([]);
});

it('rejects private cross-package imports and undeclared test dependencies', async () => {
  const root = await fixture({
    'package.json': JSON.stringify({ devDependencies: { '@example/b': 'workspace:*' } }),
    'packages/a/test/example.test.ts':
      "import '../../b/src/private';\nimport 'missing-dependency';\nimport '@example/b';",
    'packages/b/src/private.ts': 'export const value = 1;',
    'packages/b/src/index.ts': 'export {}',
  });
  const diagnostics = await testPolicyDiagnostics(root, registry, limits);
  expect(diagnostics).toEqual<unknown>(
    expect.arrayContaining([
      expect.objectContaining({ ruleId: 'MODULE-006', actual: '../../b/src/private' }),
      expect.objectContaining({ ruleId: 'DEPS-005', actual: 'missing-dependency' }),
    ]),
  );
  expect(diagnostics).not.toEqual<unknown>(
    expect.arrayContaining([expect.objectContaining({ actual: '@example/b' })]),
  );
});

it('permits a package type test to import its own implementation', async () => {
  const root = await fixture({
    'packages/a/typetest/inference.test-d.ts':
      "import type { Value } from '../src/value';\nexport type Result = Value;",
    'packages/a/src/value.ts': 'export type Value = string;',
  });
  expect(await testPolicyDiagnostics(root, registry, limits)).toEqual([]);
});

it('uses configured limits for every test directory constraint', async () => {
  const root = await fixture({
    'packages/a/test/one.test.ts': '',
    'packages/a/test/two.test.ts': '',
    'packages/a/test/child/nested.test.ts': '',
    'packages/a/test/other/nested.test.ts': '',
  });
  const configured = {
    maxFilesPerDirectory: 1,
    maxSubdirectories: 1,
    maxEntriesPerDirectory: 3,
    maxFeatureDepth: 0,
  };
  const diagnostics = await testPolicyDiagnostics(root, registry, configured);
  expect(diagnostics).toEqual<unknown>(
    expect.arrayContaining([
      expect.objectContaining({ ruleId: 'STRUCT-001', path: 'packages/a/test', expected: '<= 1' }),
      expect.objectContaining({ ruleId: 'STRUCT-002', path: 'packages/a/test', expected: '<= 1' }),
      expect.objectContaining({ ruleId: 'STRUCT-003', path: 'packages/a/test', expected: '<= 3' }),
      expect.objectContaining({
        ruleId: 'STRUCT-004',
        path: 'packages/a/test/child',
        expected: '<= 0',
      }),
    ]),
  );
});
