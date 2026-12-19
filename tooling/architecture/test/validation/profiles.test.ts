import { join } from 'node:path';
import { afterEach, expect, it } from 'bun:test';
import { makeDirectory, removeFile, removeTree, tempDir } from './policy-fixture';
import { loadPolicies, moduleCycleDiagnostics, profileDiagnostics } from '../../src/validation';
import type { Registry } from '../../src/validation';

const roots: string[] = [];
const policy = (await loadPolicies(process.cwd())).policy;
if (!policy) throw new Error('Repository architecture policy is invalid');

async function fixture(): Promise<{ root: string; registry: Registry }> {
  const root = await tempDir('tinfra-profiles-');
  roots.push(root);
  const files: Record<string, string> = {
    'package.json': '{}',
    'tsconfig.json': '{}',
    'README.md': '# Example',
    'src/index.ts': "export { value } from './feature';",
    'src/feature/index.ts': "export { value } from './value';",
    'src/feature/value.ts': 'export const value = true;',
  };
  for (const [file, contents] of Object.entries(files)) {
    const target = join(root, 'packages/example', file);
    await makeDirectory(join(target, '..'));
    await Bun.write(target, contents);
  }
  return {
    root,
    registry: {
      version: 1,
      packages: [
        {
          name: '@example/example',
          profile: 'foundation',
          path: 'packages/example',
          dependencies: [],
          entryPoints: ['packages/example/src/index.ts'],
          modules: ['example/feature'],
        },
      ],
      modules: [
        {
          id: 'example/feature',
          package: '@example/example',
          path: 'packages/example/src/feature',
          entryPoints: ['packages/example/src/feature/index.ts'],
          allowedModules: [],
        },
      ],
      externalDependencies: [],
    },
  };
}
afterEach(async () => {
  for (const root of roots.splice(0)) await removeTree(root);
});

it('accepts a registered, nonempty module and valid profile', async () => {
  const { root, registry } = await fixture();
  expect(await profileDiagnostics(root, policy, registry)).toEqual([]);
  expect(moduleCycleDiagnostics(registry)).toEqual([]);
});

it('reports missing and invalid profiles', async () => {
  const { root, registry } = await fixture();
  const item = registry.packages[0];
  if (!item) throw new Error('missing fixture');
  for (const profile of [undefined, 'unknown', 'tooling']) {
    if (profile === undefined) delete item.profile;
    else item.profile = profile;
    expect(
      (await profileDiagnostics(root, policy, registry)).some(
        (diagnostic) => diagnostic.ruleId === 'PROFILE-001',
      ),
    ).toBe(true);
  }
});

it('rejects missing required files and unauthorized root entries', async () => {
  const { root, registry } = await fixture();
  await removeFile(join(root, 'packages/example/README.md'));
  await Bun.write(join(root, 'packages/example/rogue.ts'), 'export {};');
  const ids = (await profileDiagnostics(root, policy, registry)).map((item) => item.ruleId);
  expect(ids).toContain('PROFILE-002');
  expect(ids).toContain('PROFILE-003');
});

it('allows a native Go analyzer only when registered with a module manifest', async () => {
  const { root, registry } = await fixture();
  const owner = registry.packages[0];
  if (!owner) throw new Error('missing fixture');
  const analyzer = join(root, owner.path, 'analyzer');
  await makeDirectory(analyzer);
  expect((await profileDiagnostics(root, policy, registry)).map(({ ruleId }) => ruleId)).toEqual([
    'PROFILE-003',
  ]);
  owner.nativeGoAnalyzer = true;
  expect((await profileDiagnostics(root, policy, registry)).map(({ ruleId }) => ruleId)).toEqual([
    'PROFILE-002',
  ]);
  await Bun.write(join(analyzer, 'go.mod'), 'module example.test/analyzer\n');
  expect(await profileDiagnostics(root, policy, registry)).toEqual([]);
});

it('rejects flat source files and unregistered modules', async () => {
  const { root, registry } = await fixture();
  await Bun.write(join(root, 'packages/example/src/flat.ts'), 'export {};');
  await makeDirectory(join(root, 'packages/example/src/unregistered'));
  const ids = (await profileDiagnostics(root, policy, registry)).map((item) => item.ruleId);
  expect(ids).toContain('MODULE-007');
  expect(ids).toContain('MODULE-008');
});

it('accepts mirrored test directories and rejects unowned test entries', async () => {
  const { root, registry } = await fixture();
  const test = join(root, 'packages/example/test');
  await makeDirectory(join(test, 'feature'));
  await Bun.write(join(test, 'feature/value.test.ts'), 'export {};');
  expect(
    (await profileDiagnostics(root, policy, registry)).some(
      (item) => item.ruleId === 'PROFILE-006',
    ),
  ).toBe(false);
  await Bun.write(join(test, 'flat.test.ts'), 'export {};');
  expect(
    (await profileDiagnostics(root, policy, registry)).some(
      (item) => item.ruleId === 'PROFILE-006',
    ),
  ).toBe(true);
});
it('rejects missing, invalid and empty module barrels', async () => {
  const { root, registry } = await fixture();
  const index = join(root, 'packages/example/src/feature/index.ts');
  await removeFile(index);
  expect(
    (await profileDiagnostics(root, policy, registry)).some((item) => item.ruleId === 'MODULE-009'),
  ).toBe(true);
  await Bun.write(index, 'const value = 1;');
  expect(
    (await profileDiagnostics(root, policy, registry)).some((item) => item.ruleId === 'MODULE-009'),
  ).toBe(true);
  await removeFile(join(root, 'packages/example/src/feature/value.ts'));
  expect(
    (await profileDiagnostics(root, policy, registry)).some((item) => item.ruleId === 'MODULE-010'),
  ).toBe(true);
});

it('rejects profile-incompatible dependencies and missing public entry', async () => {
  const { root, registry } = await fixture();
  const item = registry.packages[0];
  if (!item) throw new Error('missing fixture');
  item.dependencies.push('@example/adapter');
  item.entryPoints = [];
  registry.packages.push({
    name: '@example/adapter',
    profile: 'adapter',
    path: 'packages/adapter',
    dependencies: [],
    entryPoints: [],
    modules: [],
  });
  const ids = (await profileDiagnostics(root, policy, registry)).map((entry) => entry.ruleId);
  expect(ids).toContain('PROFILE-004');
  expect(ids).toContain('PROFILE-005');
});

it('rejects a registered module dependency cycle', async () => {
  const { registry } = await fixture();
  const first = registry.modules[0];
  if (!first) throw new Error('missing fixture');
  first.allowedModules.push('example/other');
  registry.modules.push({
    id: 'example/other',
    package: '@example/example',
    path: 'packages/example/src/other',
    entryPoints: [],
    allowedModules: ['example/feature'],
  });
  expect(moduleCycleDiagnostics(registry).some((item) => item.ruleId === 'MODULE-011')).toBe(true);
});
