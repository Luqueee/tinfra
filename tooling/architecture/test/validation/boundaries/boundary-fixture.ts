import path from 'node:path';
import { makeDirectory, removeTree, repositoryProfiles, tempDir } from '../policy-fixture';
const roots: string[] = [];
async function fixturePolicy(policy?: {
  tests?: unknown;
  toolingRoots?: string[];
}): Promise<object> {
  return {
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
    tests: policy
      ? policy.tests
      : {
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
  };
}
function fixtureRegistry(toolingRoots: string[] | undefined): object {
  return {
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
    toolingRoots,
    externalDependencies: ['fixture-lib'],
  };
}
export async function fixture(
  files: Record<string, string>,
  policy?: { tests?: unknown; toolingRoots?: string[] },
): Promise<string> {
  const root = await tempDir('tinfra-boundaries-');
  roots.push(root);
  const write = async (file: string, value: unknown): Promise<void> => {
    const target = path.join(root, file);
    await makeDirectory(path.dirname(target));
    await Bun.write(target, typeof value === 'string' ? value : JSON.stringify(value));
  };
  await write('tooling/policies/policy.json', await fixturePolicy(policy));
  await write('tooling/policies/exceptions.json', []);
  await write('tooling/policies/registry.json', fixtureRegistry(policy?.toolingRoots));
  await write('packages/core/package.json', {
    name: '@tinfra/core',
    exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
  });
  await write('packages/core/README.md', '# Core');
  await write('packages/core/tsconfig.json', '{}');
  await write('tsconfig.json', {
    compilerOptions: {
      module: 'ESNext',
      moduleResolution: 'Bundler',
      baseUrl: '.',
      resolveJsonModule: true,
      paths: { '@private': ['packages/core/src/feature/value'] },
    },
  });
  await write('packages/core/src/index.ts', "export type { Value } from './feature';");
  await write('packages/core/src/feature/index.ts', "export type { Value } from './value';");
  await write('packages/core/src/feature/value.ts', 'export type Value = string;');
  for (const [file, contents] of Object.entries(files)) await write(file, contents);
  return root;
}

export async function cleanupFixtures(): Promise<void> {
  for (const root of roots.splice(0)) await removeTree(root);
}
