import { $ } from 'bun';
import { join } from 'node:path';
import { afterEach, expect, it } from 'bun:test';
import { createTempDirectory } from '../../src/process';
import { distributionPackages, goAnalyzerDistribution, packageClosure } from '../../src/workspaces';

const roots: string[] = [];
async function fixture(): Promise<string> {
  const root = await createTempDirectory('tinfra-workspaces-');
  roots.push(root);
  const put = (path: string, value: unknown) => Bun.write(join(root, path), JSON.stringify(value));
  await put('package.json', { workspaces: ['packages/app', 'packages/core'] });
  await put('tooling/policies/registry.json', {
    packages: [
      {
        name: 'app',
        path: 'packages/app',
        dependencies: ['core'],
        entryPoints: ['packages/app/src/index.ts'],
      },
      {
        name: 'core',
        path: 'packages/core',
        dependencies: [],
        entryPoints: ['packages/core/src/index.ts'],
      },
    ],
  });
  await put('packages/app/package.json', {
    name: 'app',
    dependencies: { core: 'workspace:*' },
    exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
  });
  await put('packages/core/package.json', {
    name: 'core',
    exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
  });
  return root;
}
afterEach(async () => {
  for (const root of roots.splice(0)) await $`rm -rf ${root}`.quiet();
});

it('orders registered workspace dependencies before their consumers', async () => {
  expect((await distributionPackages(await fixture())).map((item) => item.name)).toEqual([
    'core',
    'app',
  ]);
});
it('rejects workspace packages missing from the registry', async () => {
  const root = await fixture();
  await Bun.write(
    join(root, 'package.json'),
    JSON.stringify({ workspaces: ['packages/app', 'packages/core', 'packages/extra'] }),
  );

  await expect(distributionPackages(root)).rejects.toThrow();
});
it('installs only the facade and its transitive dependencies for isolation', async () => {
  const packages = await distributionPackages(await fixture());
  expect(packageClosure(packages, 'core').map((item) => item.name)).toEqual(['core']);
  expect(packageClosure(packages, 'app').map((item) => item.name)).toEqual(['core', 'app']);
  expect(() => packageClosure(packages, 'missing')).toThrow();
});
it('rejects dependency mismatches and unregistered public entries', async () => {
  const root = await fixture();
  const manifest = join(root, 'packages/app/package.json');
  await Bun.write(
    manifest,
    JSON.stringify({
      name: 'app',
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    }),
  );
  await expect(distributionPackages(root)).rejects.toThrow();
  await Bun.write(
    manifest,
    JSON.stringify({
      name: 'app',
      dependencies: { core: 'workspace:*' },
      exports: {
        '.': { types: './dist/index.d.ts', import: './dist/index.js' },
        './extra': { types: './dist/extra.d.ts', import: './dist/extra.js' },
      },
    }),
  );
  await expect(distributionPackages(root)).rejects.toThrow();
});

it('rejects unsupported export conditions instead of silently omitting consumers', async () => {
  const root = await fixture();
  await Bun.write(
    join(root, 'packages/core/package.json'),
    JSON.stringify({
      name: 'core',
      exports: {
        '.': { types: './dist/index.d.ts', import: './dist/index.js', require: './dist/index.cjs' },
      },
    }),
  );
  await expect(distributionPackages(root)).rejects.toThrow();
});

it('rejects platform helper pins that do not match the CLI and library', async () => {
  const root = await fixture();
  const directory = join(root, 'packages/cli');
  const manifest = join(directory, 'package.json');
  const optionalDependencies = {
    '@tinfra/discovery-go-linux-x64': '1.0.0',
    '@tinfra/discovery-go-darwin-arm64': '1.0.0',
  };
  const library = join(root, 'packages/tinfra');
  const peerDependenciesMeta = Object.fromEntries(
    Object.keys(optionalDependencies).map((name) => [name, { optional: true }]),
  );
  await Bun.write(
    join(library, 'package.json'),
    JSON.stringify({
      version: '1.0.0',
      peerDependencies: optionalDependencies,
      peerDependenciesMeta,
    }),
  );
  await Bun.write(manifest, JSON.stringify({ version: '1.0.0', optionalDependencies }));
  expect((await goAnalyzerDistribution(root)).version).toBe('1.0.0');
  await Bun.write(manifest, JSON.stringify({ version: '1.0.1', optionalDependencies }));
  await expect(goAnalyzerDistribution(root)).rejects.toThrow('must be pinned');
});
