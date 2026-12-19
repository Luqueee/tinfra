import path from 'node:path';
import { afterEach, expect, it } from 'bun:test';
import { cleanupFixtures, fixture } from './boundary-fixture';
import { linkPath, movePath } from '../policy-fixture';
import { validateArchitecture } from '../../../src/validation';

afterEach(cleanupFixtures);

it('accepts registered adapter and root test locations and rejects misplaced tests', async () => {
  const root = await fixture({
    'tooling/policies/registry.json': JSON.stringify({
      version: 1,
      packages: [
        {
          name: '@tinfra/core',
          path: 'packages/core',
          dependencies: [],
          entryPoints: ['packages/core/src/index.ts'],
          modules: ['core'],
        },
        {
          name: 'tinfra/http',
          path: 'packages/adapters/http',
          dependencies: [],
          entryPoints: ['packages/adapters/http/src/index.ts'],
          modules: ['http'],
        },
      ],
      modules: [
        {
          id: 'core',
          package: '@tinfra/core',
          path: 'packages/core/src',
          entryPoints: ['packages/core/src/index.ts'],
          allowedModules: [],
        },
        {
          id: 'http',
          package: 'tinfra/http',
          path: 'packages/adapters/http/src',
          entryPoints: ['packages/adapters/http/src/index.ts'],
          allowedModules: [],
        },
      ],
      toolingRoots: ['tooling/distribution/src'],
      externalDependencies: [],
    }),
    'packages/adapters/http/package.json': JSON.stringify({
      name: 'tinfra/http',
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    }),
    'packages/adapters/http/src/index.ts': 'export {};',
    'tooling/distribution/src/build.ts': 'export const build = true;',
    'packages/adapters/http/test/client.test.ts': 'export {};',
    'packages/adapters/http/typetest/client.ts': 'export {};',
    'tests/distribution/smoke.test.ts': 'export {};',
    'tests/misplaced.test.ts': 'export {};',
    'packages/core/test/invalid.test-d.ts': 'export {};',
    'tooling/distribution/test/build.test.ts': 'export {};',
    'packages/core/misplaced.test.ts': 'export {};',
  });
  const diagnostics = (await validateArchitecture(root)).filter(
    (item) => item.ruleId === 'STRUCT-005',
  );
  expect(diagnostics.map((item) => item.path)).toEqual([
    'packages/core/misplaced.test.ts',
    'packages/core/test/invalid.test-d.ts',
    'tests/misplaced.test.ts',
  ]);
});

it('rejects missing, unknown, and invalid test policy fields', async () => {
  for (const tests of [
    undefined,
    { maxFilesPerDirectory: 8 },
    {
      maxFilesPerDirectory: 8,
      maxSubdirectories: 6,
      maxEntriesPerDirectory: 10,
      maxFeatureDepth: 4,
      extra: 1,
    },
    {
      maxFilesPerDirectory: -1,
      maxSubdirectories: 6,
      maxEntriesPerDirectory: 10,
      maxFeatureDepth: 4,
    },
    {
      maxFilesPerDirectory: 8,
      maxSubdirectories: 6,
      maxEntriesPerDirectory: 10,
      maxFeatureDepth: 1.5,
    },
  ]) {
    expect(await validateArchitecture(await fixture({}, { tests }))).toEqual<unknown>(
      expect.arrayContaining([expect.objectContaining({ ruleId: 'POLICY-001' })]),
    );
  }
});

it('accepts registered feature entries and rejects private alias imports', async () => {
  expect(await validateArchitecture(await fixture({}))).toEqual([]);
  const root = await fixture({
    'packages/core/src/index.ts': "export type { Value } from '@private';",
  });
  expect(await validateArchitecture(root)).toEqual<unknown>(
    expect.arrayContaining([expect.objectContaining({ ruleId: 'MODULE-002', actual: '@private' })]),
  );
});
it('includes import type expressions in cycle and boundary checks', async () => {
  const root = await fixture({
    'tooling/policies/registry.json': JSON.stringify({
      version: 1,
      packages: [
        {
          name: '@tinfra/core',
          profile: 'foundation',
          path: 'packages/core',
          dependencies: [],
          entryPoints: ['packages/core/src/index.ts'],
          modules: ['feature', 'other'],
        },
      ],
      modules: [
        {
          id: 'feature',
          package: '@tinfra/core',
          path: 'packages/core/src/feature',
          entryPoints: ['packages/core/src/feature/index.ts'],
          allowedModules: [],
        },
        {
          id: 'other',
          package: '@tinfra/core',
          path: 'packages/core/src/other',
          entryPoints: ['packages/core/src/other/index.ts'],
          allowedModules: [],
        },
      ],
      externalDependencies: [],
    }),
    'packages/core/src/feature/value.ts': "export type Value = import('../other/value').Other;",
    'packages/core/src/other/index.ts': "export type { Other } from './value';",
    'packages/core/src/other/value.ts': "export type Other = import('../feature/value').Value;",
  });
  const rules = (await validateArchitecture(root)).map((item) => item.ruleId);
  expect(rules).toEqual<unknown>(expect.arrayContaining(['DEPS-006', 'MODULE-001', 'MODULE-002']));
});
it('rejects hidden sources, suppressions in tests, default exports and catch-all names', async () => {
  const root = await fixture({
    '.hidden/rogue.ts': 'export {};',
    'packages/core/test/value.test.ts': '// @ts-ignore\nexport {};',
    'packages/core/src/utils/value.ts': 'export default 1;',
  });
  const rules = (await validateArchitecture(root)).map((item) => item.ruleId);
  expect(rules).toEqual<unknown>(
    expect.arrayContaining(['STRUCT-007', 'POLICY-001', 'EXPORT-002', 'NAME-001']),
  );
});
it('rejects unregistered manifest exports and symlinked source roots', async () => {
  const root = await fixture({
    'packages/core/package.json': JSON.stringify({
      name: '@tinfra/core',
      exports: { './*': './src/*' },
    }),
  });
  const source = path.join(root, 'packages/core/src');
  const moved = path.join(root, 'packages/core/actual');
  // Keep the link target inside the package to exercise symlink rejection, not traversal.
  await movePath(source, moved);
  await linkPath(moved, source);
  const rules = (await validateArchitecture(root)).map((item) => item.ruleId);
  expect(rules).toEqual<unknown>(
    expect.arrayContaining(['EXPORT-004', 'STRUCT-004', 'REGISTRY-001']),
  );
});

it('rejects fixture placement in production and production example imports', async () => {
  const root = await fixture({
    'packages/core/src/feature/fixtures/value.ts': 'export const value = true;',
    'packages/core/src/feature/value.ts':
      "export type Value = typeof import('../../../examples/example').value;",
    'packages/examples/example.ts': 'export const value = true;',
  });
  const rules = (await validateArchitecture(root)).map((item) => item.ruleId);
  expect(rules).toEqual<unknown>(expect.arrayContaining(['STRUCT-006', 'MODULE-003']));
});

it('treats node:, bun: and bun as runtime builtins rather than external dependencies', async () => {
  const diagnostics = await validateArchitecture(
    await fixture({
      'packages/core/src/feature/value.ts':
        "import { $ } from 'bun';\nimport { test } from 'bun:test';\nimport path from 'node:path';\nexport const value = [$, test, path];",
    }),
  );
  expect(diagnostics.filter((item) => item.ruleId.startsWith('DEPS-00'))).toEqual([]);
});

it('requires external imports in production dependencies', async () => {
  const files = {
    'packages/core/src/feature/value.ts':
      "import type { Value } from 'fixture-lib'; export type { Value };",
    'node_modules/fixture-lib/index.d.ts': 'export type Value = string;',
  };
  const missing = await validateArchitecture(await fixture(files));
  expect(missing).toEqual<unknown>(
    expect.arrayContaining([
      expect.objectContaining({ ruleId: 'DEPS-005', actual: 'fixture-lib' }),
    ]),
  );
  const declared = await fixture({
    ...files,
    'packages/core/package.json': JSON.stringify({
      name: '@tinfra/core',
      dependencies: { 'fixture-lib': '1.0.0' },
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    }),
  });
  expect(await validateArchitecture(declared)).toEqual([]);
  const manifest = {
    name: '@tinfra/core',
    exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    peerDependencies: { 'fixture-lib': '^1.0.0' },
  };
  const requiredPeer = await fixture({
    ...files,
    'packages/core/package.json': JSON.stringify(manifest),
  });
  expect(await validateArchitecture(requiredPeer)).toEqual<unknown>(
    expect.arrayContaining([expect.objectContaining({ ruleId: 'DEPS-005' })]),
  );
  const optionalPeer = await fixture({
    ...files,
    'packages/core/package.json': JSON.stringify({
      ...manifest,
      peerDependenciesMeta: { 'fixture-lib': { optional: true } },
    }),
  });
  expect(await validateArchitecture(optionalPeer)).toEqual([]);
});

it('allows documented negative type assertions only in type tests', async () => {
  const root = await fixture({
    'packages/core/typetest/value.test-d.ts':
      '// @ts-expect-error -- string is not a number\nconst value: number = "x";',
    'packages/core/typetest/undocumented.test-d.ts':
      '// @ts-expect-error\nconst value: number = "x";',
    'packages/core/test/value.test.ts':
      '// @ts-expect-error -- not a type test\nconst value: number = "x";',
  });
  const violations = (await validateArchitecture(root)).filter(
    (item) => item.ruleId === 'POLICY-001',
  );
  expect(violations.map((item) => item.path)).toEqual([
    'packages/core/test/value.test.ts',
    'packages/core/typetest/undocumented.test-d.ts',
  ]);
});

it('rejects resolved TypeScript outside registered source while allowing assets and external packages', async () => {
  const root = await fixture({
    'packages/core/src/feature/value.ts': [
      "import '../../../../dist/value';",
      "import '../../../../build/value';",
      "import '../../../../coverage/value';",
      "import './asset.json';",
      "import 'fixture-lib';",
      'export type Value = string;',
    ].join('\n'),
    'packages/core/package.json': JSON.stringify({
      name: '@tinfra/core',
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
      dependencies: { 'fixture-lib': '1.0.0' },
    }),
    'dist/value.ts': 'export const value = 1;',
    'build/value.ts': 'export const value = 1;',
    'coverage/value.ts': 'export const value = 1;',
    'packages/core/src/feature/asset.json': '{}',
    'node_modules/fixture-lib/package.json': JSON.stringify({ types: 'index.d.ts' }),
    'node_modules/fixture-lib/index.d.ts': 'export declare const value: string;',
  });
  const all = await validateArchitecture(root);
  const diagnostics = all.filter(
    (item) =>
      item.message === 'Resolved TypeScript import must live under an authorized source root.',
  );
  expect(all.filter((item) => item.ruleId === 'DEPS-002')).toEqual([]);
  expect(
    diagnostics.map((item) => item.actual).toSorted((a, b) => (a ?? '').localeCompare(b ?? '')),
  ).toEqual(['build/value.ts', 'coverage/value.ts', 'dist/value.ts']);
});

it('requires tooling to import packages by public name rather than private paths', async () => {
  const root = await fixture(
    {
      'tooling/check/src/check.ts': [
        "import type { Value } from '@tinfra/core';",
        "import type { Value as Private } from '../../../packages/core/src/feature/value';",
        'export type Result = Value | Private;',
      ].join('\n'),
    },
    {
      tests: {
        maxFilesPerDirectory: 8,
        maxSubdirectories: 6,
        maxEntriesPerDirectory: 10,
        maxFeatureDepth: 4,
      },
      toolingRoots: ['tooling/check/src'],
    },
  );
  expect(
    (await validateArchitecture(root)).filter((item) => item.ruleId === 'MODULE-006'),
  ).toEqual<unknown>([
    expect.objectContaining({
      path: 'tooling/check/src/check.ts',
      actual: '../../../packages/core/src/feature/value',
    }),
  ]);
});
