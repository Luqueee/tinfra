import path from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import { linkPath, makeDirectory, removeFile, removeTree, tempDir } from './policy-fixture';
import {
  configPolicyDiagnostics,
  repositorySources,
  separationDiagnostics,
  sourceEscapeDiagnostics,
} from '../../src/validation';
import type { Registry } from '../../src/validation';

const roots: string[] = [];
const registry: Registry = {
  version: 1,
  packages: [
    { name: '@tinfra/core', path: 'packages/core', dependencies: [], entryPoints: [], modules: [] },
  ],
  modules: [],
  externalDependencies: [],
};
async function fixture(files: string[]): Promise<string> {
  const root = await tempDir('tinfra-config-policy-');
  roots.push(root);
  for (const file of files) {
    const absolute = path.join(root, file);
    await makeDirectory(path.dirname(absolute));
    await Bun.write(absolute, '{}');
  }
  return root;
}
afterEach(async () => {
  for (const root of roots.splice(0)) await removeTree(root);
});
const hash = (value: string) => new Bun.CryptoHasher('sha256').update(value).digest('hex');
async function generated(root: string, automatic = false, changedContract = false): Promise<void> {
  const contract = { pages: [] };
  const source = JSON.stringify(contract);
  const files: Record<string, string> = {
    'web.ts': 'export const web = {} as const;\n',
    'registry.d.ts': "import type { web } from './web.js';\n",
    'web.json': '{}\n',
  };
  if (automatic)
    files['discovery.json'] = JSON.stringify({
      contract: changedContract ? { pages: [1] } : contract,
      observed: true,
    });
  const directory = path.join(root, 'project/.tinfra/site');
  await makeDirectory(directory);
  await Bun.write(path.join(root, 'project/site.json'), source);
  for (const [name, content] of Object.entries(files))
    await Bun.write(path.join(directory, name), content);
  await Bun.write(
    path.join(directory, 'tinfra-manifest.json'),
    JSON.stringify({
      version: 1,
      generator: 'tinfra-web-model-2',
      dependencies: {},
      sources: [
        { id: automatic ? 'tinfra:automatic-web-discovery' : 'site.json', sha256: hash(source) },
      ],
      files: Object.fromEntries(Object.entries(files).map(([name, value]) => [name, hash(value)])),
    }),
  );
}
async function violations(root: string): Promise<string[]> {
  return (await separationDiagnostics(root, [], registry))
    .filter((item) => item.path.startsWith('project/.tinfra/') && item.ruleId === 'STRUCT-007')
    .map((item) => item.path);
}

it('permits central and registered project configurations, ignoring installed or generated files', async () => {
  const root = await fixture([
    '.oxlintrc.json',
    '.oxfmtrc.json',
    'tsconfig.json',
    'tsconfig.base.json',
    'packages/core/tsconfig.json',
    'packages/core/typetest/tsconfig.json',
    'tests/distribution/tsconfig.json',
    'examples/react-router-ssr/tsconfig.json',
    'website/tsconfig.json',
    'node_modules/dependency/.oxlintrc.json',
    'packages/core/dist/tsconfig.json',
  ]);
  expect(await configPolicyDiagnostics(root, registry)).toEqual([]);
});

it('allows a registered tooling project config but rejects an unregistered one', async () => {
  const root = await fixture(['tooling/example/tsconfig.json', 'tooling/rogue/tsconfig.json']);
  const diagnostics = await configPolicyDiagnostics(root, {
    ...registry,
    toolingRoots: ['tooling/example/src'],
  });
  expect(diagnostics.map((item) => item.path)).toEqual(['tooling/rogue/tsconfig.json']);
});

it('rejects nested lint and formatter overrides and unauthorized project configurations', async () => {
  const files = [
    'packages/core/src/.oxlintrc.json',
    'packages/core/.oxfmtrc.json',
    'packages/core/src/oxlint.config.ts',
    'packages/core/src/tsconfig.json',
    'packages/core/tsconfig.loose.json',
    'packages/unknown/tsconfig.json',
    'examples/react-router-ssr/tsconfig.loose.json',
    'website/src/tsconfig.json',
    'website/.oxlintrc.json',
    'examples/other/tsconfig.json',
  ];
  const root = await fixture(files);
  expect(
    (await configPolicyDiagnostics(root, registry)).map((item) => item.path).toSorted(),
  ).toEqual(files.toSorted());
});

it('reports symlinks masked by excluded directory names and hidden source in excluded directories', async () => {
  const root = await fixture(['packages/core/src/.git/hidden.ts', 'outside/value.ts']);
  await linkPath(path.join(root, 'outside'), path.join(root, 'packages/core/src/dist'));
  expect(await sourceEscapeDiagnostics(root)).toEqual<unknown>(
    expect.arrayContaining([
      expect.objectContaining({ ruleId: 'STRUCT-007', path: 'packages/core/src/.git/hidden.ts' }),
      expect.objectContaining({ ruleId: 'STRUCT-004', path: 'packages/core/src/dist' }),
    ]),
  );
});

it('rejects ordinary repository symlinks and hidden source while allowing ordinary source', async () => {
  const root = await fixture(['packages/core/src/value.ts', 'packages/core/src/.hidden/value.ts']);
  await linkPath(
    path.join(root, 'packages/core/src/value.ts'),
    path.join(root, 'packages/core/src/link.ts'),
  );
  const diagnostics = await separationDiagnostics(
    root,
    [path.join(root, 'packages/core/src/value.ts')],
    registry,
  );
  expect(diagnostics).toEqual<unknown>(
    expect.arrayContaining([
      expect.objectContaining({ ruleId: 'STRUCT-007', path: 'packages/core/src/.hidden/value.ts' }),
      expect.objectContaining({ ruleId: 'STRUCT-004', path: 'packages/core/src/link.ts' }),
    ]),
  );
  expect(diagnostics.some((item) => item.path === 'packages/core/src/value.ts')).toBe(false);
});

it('allows only registered test roots and designated root test categories', async () => {
  const allowed = [
    'packages/core/test/feature/value.test.ts',
    'packages/core/typetest/value.test-d.ts',
    'tooling/check/test/value.test.ts',
    'tooling/check/typetest/value.test-d.ts',
    'tests/generation/fiber/shared-request/generate.test.ts',
    'tests/generation/fiber/shared-request/app/client.ts',
    'tests/projects/lifecycle/services/service.ts',
    'tests/projects/checkout/services/billing/client.ts',
    'tests/http/go-consumer/server/client.ts',
    'tests/distribution/value.test.ts',
  ];
  const rejected = [
    'packages/core/nested/test/value.test.ts',
    'packages/core/nested/typetest/value.test-d.ts',
    'packages/unknown/test/value.test.ts',
    'tooling/unknown/test/value.test.ts',
    'tests/unknown/value.test.ts',
    'tests/projects/value.test-d.ts',
    'tests/integration/value.test.ts',
    'tests/conformance/value.test.ts',
    'tests/fixtures/value.ts',
    'tests/e2e/value.test.ts',
  ];
  const root = await fixture([...allowed, ...rejected]);
  const diagnostics = (
    await separationDiagnostics(root, [], {
      ...registry,
      toolingRoots: ['tooling/check/src'],
    })
  ).filter((item) => item.ruleId === 'STRUCT-005');
  expect(diagnostics.map((item) => item.path).toSorted()).toEqual(rejected.toSorted());
});

it('lets examples keep their own sources and tests, but not hide them', async () => {
  const root = await fixture([
    'examples/object/tinfra.config.ts',
    'examples/object/users.test.ts',
    'examples/.hidden/value.ts',
    'scripts/value.ts',
  ]);
  const diagnostics = await separationDiagnostics(root, [], registry);
  expect([...new Set(diagnostics.map((item) => item.path))].toSorted()).toEqual([
    'examples/.hidden/value.ts',
    'scripts/value.ts',
  ]);
});
describe('owned web artifacts', () => {
  it('accepts matching owned artifacts but rejects unrelated hidden TypeScript', async () => {
    const root = await fixture([]);
    await generated(root);
    expect(await violations(root)).toEqual([]);
    expect(await repositorySources(root)).toEqual([]);
    await Bun.write(path.join(root, 'project/.tinfra/site/other.ts'), 'export {};\n');
    expect(await violations(root)).toContain('project/.tinfra/site/other.ts');
  });

  it('accepts automatic artifacts only while discovery and its contract remain intact', async () => {
    const root = await fixture([]);
    await generated(root, true);
    expect(await violations(root)).toEqual([]);
    expect(await repositorySources(root)).toEqual([]);
    await Bun.write(path.join(root, 'project/.tinfra/site/other.ts'), 'export {};\n');
    expect(await violations(root)).toContain('project/.tinfra/site/other.ts');
    await removeFile(path.join(root, 'project/.tinfra/site/other.ts'));
    await Bun.write(path.join(root, 'project/.tinfra/site/discovery.json'), '{}');
    expect(await violations(root)).toContain('project/.tinfra/site/web.ts');
    await generated(root, true, true);
    expect(await violations(root)).toContain('project/.tinfra/site/web.ts');
    await generated(root, true);
    await removeFile(path.join(root, 'project/.tinfra/site/discovery.json'));
    expect(await violations(root)).toContain('project/.tinfra/site/registry.d.ts');
    await linkPath(
      path.join(root, 'project/site.json'),
      path.join(root, 'project/.tinfra/site/discovery.json'),
    );
    expect(await violations(root)).toContain('project/.tinfra/site/web.ts');
  });

  it('rejects changed artifacts, source, and unsupported manifests', async () => {
    const root = await fixture([]);
    await generated(root);
    await Bun.write(path.join(root, 'project/.tinfra/site/web.ts'), 'export const web = 1;\n');
    expect(await violations(root)).toContain('project/.tinfra/site/web.ts');
    await generated(root);
    await Bun.write(path.join(root, 'project/site.json'), '{}');
    expect(await violations(root)).toContain('project/.tinfra/site/registry.d.ts');
    await generated(root);
    await Bun.write(path.join(root, 'project/.tinfra/site/tinfra-manifest.json'), '{}');
    expect(await violations(root)).toContain('project/.tinfra/site/web.ts');
  });

  it('rejects symlinked artifacts and sources', async () => {
    const root = await fixture([]);
    await generated(root);
    const artifact = path.join(root, 'project/.tinfra/site/web.json');
    await removeFile(artifact);
    await linkPath(path.join(root, 'project/site.json'), artifact);
    expect(await violations(root)).toContain('project/.tinfra/site/web.ts');
    await removeFile(artifact);
    await generated(root);
    const source = path.join(root, 'project/site.json');
    await removeFile(source);
    await linkPath(path.join(root, 'project/.tinfra/site/web.json'), source);
    expect(await violations(root)).toContain('project/.tinfra/site/web.ts');
  });
});
