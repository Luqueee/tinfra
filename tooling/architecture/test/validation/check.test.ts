import path from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import { linkPath, makeDirectory, removeTree, repositoryProfiles, tempDir } from './policy-fixture';
import { validateArchitecture } from '../../src/validation';

const roots: string[] = [];
type FixtureOptions = {
  files?: Record<string, string>;
  registry?: unknown;
  policy?: Record<string, unknown>;
  exceptions?: unknown;
};
async function fixture(options: FixtureOptions = {}): Promise<string> {
  const root = await tempDir('tinfra-architecture-');
  roots.push(root);
  await makeDirectory(path.join(root, 'tooling/policies'));
  await makeDirectory(path.join(root, 'packages/core/src'));
  await Bun.write(
    path.join(root, 'packages/core/package.json'),
    JSON.stringify({
      name: '@tinfra/core',
      dependencies: {},
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    }),
  );
  await Bun.write(path.join(root, 'packages/core/README.md'), '# Core');
  await Bun.write(path.join(root, 'packages/core/tsconfig.json'), '{}');
  const registry = options.registry ?? {
    version: 1,
    packages: [
      {
        name: '@tinfra/core',
        profile: 'foundation',
        path: 'packages/core',
        dependencies: [],
        entryPoints: ['packages/core/src/index.ts'],
        modules: ['core'],
      },
    ],
    modules: [
      {
        id: 'core',
        package: '@tinfra/core',
        path: 'packages/core/src/core',
        entryPoints: ['packages/core/src/core/index.ts'],
        allowedModules: [],
      },
    ],
    externalDependencies: [],
  };
  const policy = {
    version: 1,
    production: {
      maxFilesPerDirectory: 8,
      maxSubdirectories: 6,
      maxEntriesPerDirectory: 10,
      maxFeatureDepth: 4,
      maxFileLines: 250,
      maxFunctionLines: 50,
      maxComplexity: 10,
      maxNesting: 3,
      maxParameters: 4,
    },
    tests: {
      maxFilesPerDirectory: 8,
      maxSubdirectories: 6,
      maxEntriesPerDirectory: 10,
      maxFeatureDepth: 4,
    },
    dependencies: {
      defaultPolicy: 'deny',
      allowCycles: false,
      allowNonLiteralDynamicImports: false,
    },
    barrels: { allowWildcard: false, allowExecutableStatements: false, allowDefaultExport: false },
    profiles: await repositoryProfiles(),
    exceptions: 'exceptions.json',
    ...options.policy,
  };
  await Bun.write(path.join(root, 'tooling/policies/policy.json'), JSON.stringify(policy));
  await Bun.write(path.join(root, 'tooling/policies/registry.json'), JSON.stringify(registry));
  await Bun.write(
    path.join(root, 'tooling/policies/exceptions.json'),
    JSON.stringify(options.exceptions ?? []),
  );
  const files = options.files ?? {
    'packages/core/src/index.ts': "export { core } from './core';\n",
    'packages/core/src/core/index.ts': "export { core } from './value';\n",
    'packages/core/src/core/value.ts': 'export const core = true;\n',
  };
  for (const [file, contents] of Object.entries(files)) {
    const absolute = path.join(root, file);
    await makeDirectory(path.dirname(absolute));
    await Bun.write(absolute, contents);
  }
  return root;
}
afterEach(async () => {
  for (const root of roots.splice(0)) await removeTree(root);
});

describe('validateArchitecture', () => {
  it('accepts a known-good minimal registered package', async () => {
    expect(await validateArchitecture(await fixture())).toEqual([]);
  });

  it('rejects production TypeScript outside registered source roots', async () => {
    const root = await fixture({
      files: {
        'packages/core/src/index.ts': "export { core } from './core';",
        'packages/core/src/core/index.ts': "export { core } from './value';",
        'packages/core/src/core/value.ts': 'export const core = true;',
        'rogue.ts': 'export const rogue = true;',
        'packages/unregistered/src/hidden.ts': 'export const hidden = true;',
      },
    });
    expect(
      (await validateArchitecture(root))
        .filter((item) => item.ruleId === 'STRUCT-007')
        .map((item) => item.path),
    ).toEqual(['packages/unregistered/src/hidden.ts', 'rogue.ts']);
  });

  it('authorizes the Astro site source but not other TypeScript in its tree', async () => {
    const root = await fixture({
      files: {
        'website/src/content.config.ts': 'export const content = true;',
        'website/.astro/types.d.ts': 'export declare const generated: true;',
        'website/.astro/content.d.ts': 'export declare const generated: true;',
        'website/.astro/extra.ts': 'export const extra = true;',
        'website/src/.hidden/extra.ts': 'export const extra = true;',
        'website/extra.ts': 'export const extra = true;',
      },
    });
    const rejected = (await validateArchitecture(root))
      .filter((item) => item.ruleId === 'STRUCT-007')
      .map((item) => item.path);
    expect([...new Set(rejected)]).toEqual([
      'website/.astro/extra.ts',
      'website/extra.ts',
      'website/src/.hidden/extra.ts',
    ]);
  });

  it('reports malformed TypeScript rather than silently accepting it', async () => {
    const diagnostics = await validateArchitecture(
      await fixture({ files: { 'packages/core/src/index.ts': 'export {' } }),
    );
    expect(
      diagnostics.some((item) => item.ruleId === 'DEPS-002' && item.message.includes('syntax')),
    ).toBe(true);
  });

  it('detects dynamic imports in tooling roots', async () => {
    const registry = {
      version: 1,
      packages: [
        {
          name: '@tinfra/core',
          path: 'packages/core',
          dependencies: [],
          entryPoints: ['packages/core/src/index.ts'],
          modules: ['core'],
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
      ],
      toolingRoots: ['tooling/distribution/src'],
      externalDependencies: [],
    };
    const root = await fixture({
      registry,
      files: {
        'packages/core/src/index.ts': "export { core } from './core';",
        'packages/core/src/core.ts': 'export const core = true;',
        'tooling/distribution/src/build.ts': "const name = './part'; void import(name);",
      },
    });
    expect(
      (await validateArchitecture(root)).some(
        (item) => item.ruleId === 'DEPS-001' && item.path === 'tooling/distribution/src/build.ts',
      ),
    ).toBe(true);
  });
});

describe('dependency boundaries', () => {
  it('resolves TS-config aliases, re-export chains, and type-only edges', async () => {
    const root = await fixture({
      files: {
        'packages/core/src/index.ts': "export { value } from '@feature';\n",
        'packages/core/src/feature/index.ts': "export { value } from './value';\n",
        'packages/core/src/feature/value.ts':
          "import type { Other } from './types';\nexport const value: Other = 'ok';\n",
        'packages/core/src/feature/types.ts': 'export type Other = string;\n',
      },
      registry: {
        version: 1,
        packages: [
          {
            name: '@tinfra/core',
            profile: 'foundation',
            path: 'packages/core',
            dependencies: [],
            entryPoints: ['packages/core/src/index.ts'],
            modules: ['feature'],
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
        ],
        externalDependencies: [],
      },
    });
    await Bun.write(
      path.join(root, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          module: 'ESNext',
          moduleResolution: 'Bundler',
          baseUrl: '.',
          paths: { '@feature': ['packages/core/src/feature'] },
        },
      }),
    );
    expect(await validateArchitecture(root)).toEqual([]);
  });

  it('rejects wildcard and executable barrel exports', async () => {
    const diagnostics = await validateArchitecture(
      await fixture({
        files: {
          'packages/core/src/index.ts':
            "export * from './thing';\nexport const sideEffect = true;\n",
          'packages/core/src/thing.ts': 'export const value = 1;\n',
        },
      }),
    );
    expect(diagnostics.map((item) => item.ruleId)).toEqual<unknown>(
      expect.arrayContaining(['EXPORT-001', 'EXPORT-003']),
    );
  });
});

describe('relative import policy', () => {
  it('allows only the generated view and contract types of an example, by name', async () => {
    const diagnostics = await validateArchitecture(
      await fixture({
        files: {
          'examples/app/home.test.ts':
            "import './.tinfra/project.mjs';\nimport './.tinfra/other.mjs';\nimport './project.mjs';\n",
          'examples/app/.tinfra/project.d.mts': "import './project.js';\n",
          'examples/app/.tinfra/other.d.mts': 'export {};\n',
          'examples/app/.tinfra/api/greeter_pb.d.ts': 'export {};\n',
          'examples/app/.tinfra/api/greeter_pb.ts': 'export {};\n',
          'examples/app/.tinfra/contracts/api.d.mts': 'export {};\n',
        },
      }),
    );
    const at = (ruleId: string) =>
      diagnostics.filter((item) => item.ruleId === ruleId).map((item) => item.line ?? item.path);
    expect(at('MODULE-004')).toEqual([2, 3]);
    expect(new Set(at('STRUCT-007'))).toEqual(
      new Set(['examples/app/.tinfra/api/greeter_pb.ts', 'examples/app/.tinfra/other.d.mts']),
    );
  });

  it('rejects explicit extensions and explicit index imports', async () => {
    const diagnostics = await validateArchitecture(
      await fixture({
        files: {
          'packages/core/src/index.ts': "import './thing.js';\nimport './index';\n",
          'packages/core/src/thing.ts': 'export {};\n',
        },
      }),
    );
    expect(diagnostics.map((item) => item.ruleId)).toEqual<unknown>(
      expect.arrayContaining(['MODULE-004', 'MODULE-005']),
    );
    expect(diagnostics).toEqual<unknown>(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: 'MODULE-004', line: 1, column: 8 }),
        expect.objectContaining({ ruleId: 'MODULE-005', line: 2, column: 8 }),
      ]),
    );
  });

  it('rejects explicit extensions in import type expressions', async () => {
    const diagnostics = await validateArchitecture(
      await fixture({
        files: {
          'packages/core/src/index.ts': "export type { Value } from './value';",
          'packages/core/src/value.ts': "export type Value = import('./other.ts').Other;",
          'packages/core/src/other.ts': 'export type Other = string;',
        },
      }),
    );
    expect(diagnostics).toEqual<unknown>(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'MODULE-004',
          path: 'packages/core/src/value.ts',
          line: 1,
        }),
      ]),
    );
  });
});

describe('dependency and structural violations', () => {
  it('rejects unknown external imports and non-literal dynamic imports', async () => {
    const diagnostics = await validateArchitecture(
      await fixture({
        files: {
          'packages/core/src/index.ts':
            "import 'unlisted-package';\nconst name = './core';\nvoid import(name);\n",
        },
      }),
    );
    expect(diagnostics.map((item) => item.ruleId)).toEqual<unknown>(
      expect.arrayContaining(['DEPS-001', 'DEPS-004']),
    );
  });

  it('rejects cycles including type edges', async () => {
    const diagnostics = await validateArchitecture(
      await fixture({
        files: {
          'packages/core/src/index.ts': "export type { A } from './core';\n",
          'packages/core/src/core/index.ts': "export type { A } from './a';\n",
          'packages/core/src/core/a.ts': "import type { B } from './b';\nexport type A = B;\n",
          'packages/core/src/core/b.ts': "import type { A } from './a';\nexport type B = A;\n",
        },
      }),
    );
    expect(diagnostics.some((item) => item.ruleId === 'DEPS-006')).toBe(true);
  });

  it('rejects production/test path mixing and production imports of tests', async () => {
    const diagnostics = await validateArchitecture(
      await fixture({
        files: {
          'packages/core/src/index.ts':
            "import { helper } from '../test/helper';\nexport { helper };\n",
          'packages/core/test/helper.ts': 'export const helper = true;\n',
          'packages/core/src/bad.test.ts': 'export {};\n',
        },
      }),
    );
    expect(diagnostics.map((item) => item.ruleId)).toEqual<unknown>(
      expect.arrayContaining(['MODULE-003', 'STRUCT-006']),
    );
  });

  it('rejects invalid registry fields and unapproved package dependencies', async () => {
    const root = await fixture({
      registry: {
        version: 1,
        packages: [],
        modules: [],
        externalDependencies: [],
        unexpected: true,
      },
    });
    expect((await validateArchitecture(root)).some((item) => item.ruleId === 'POLICY-001')).toBe(
      true,
    );
  });

  it('rejects symlinks and structural overages', async () => {
    const files: Record<string, string> = { 'packages/core/src/index.ts': 'export {};\n' };
    for (let index = 0; index < 9; index++)
      files[`packages/core/src/f${index}.ts`] = 'export {};\n';
    const root = await fixture({ files });
    await makeDirectory(path.join(root, 'outside'));
    await Bun.write(path.join(root, 'outside/hidden.ts'), 'export {};');
    await linkPath(path.join(root, 'outside'), path.join(root, 'packages/core/src/linked'));
    expect((await validateArchitecture(root)).map((item) => item.ruleId)).toEqual<unknown>(
      expect.arrayContaining(['STRUCT-001', 'STRUCT-004']),
    );
  });

  it('fails closed for expired and unused exceptions', async () => {
    const root = await fixture({
      exceptions: [
        {
          ruleId: 'SIZE-001',
          path: 'packages/core/src/index.ts',
          reason: 'large cohesive mapper',
          owner: 'maintainer',
          issue: 'TINFRA-1',
          expires: '2020-01-01',
        },
      ],
    });
    expect((await validateArchitecture(root)).some((item) => item.ruleId === 'POLICY-001')).toBe(
      true,
    );
  });
});
