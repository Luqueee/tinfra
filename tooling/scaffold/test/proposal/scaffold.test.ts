import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import { planScaffold, writeScaffold } from '../../src/proposal';

const roots: string[] = [];
const sources = {
  entry: "export { add } from './model';\n",
  implementation: 'export const add = (a: number, b: number): number => a + b;\n',
  test: "import { expect, it } from 'vitest';\nimport { add } from '../../src/request';\nit('adds', () => expect(add(2, 3)).toBe(5));\n",
};

async function fixture(): Promise<string> {
  const root = join(Bun.env.TMPDIR ?? '/tmp', `tinfra-scaffold-${crypto.randomUUID()}`);
  await Bun.$`mkdir ${root}`.quiet();
  roots.push(root);
  await Bun.write(
    join(root, 'tooling/policies/policy.json'),
    JSON.stringify({ profiles: { foundation: {}, adapter: {} } }),
  );
  await Bun.write(
    join(root, 'tooling/policies/registry.json'),
    JSON.stringify({ packages: [{ name: '@tinfra/core', path: 'packages/core' }] }),
  );
  return root;
}

afterEach(async () => {
  for (const root of roots.splice(0)) await Bun.$`rm -rf ${root}`.quiet();
});

describe('scaffold', () => {
  it('previews an adapter without mutating the workspace and writes its proposed files', async () => {
    const root = await fixture();
    const plan = await planScaffold(root, {
      kind: 'adapter',
      name: 'http-client',
      profile: 'adapter',
      moduleName: 'request',
      packageEntry: "export { add } from './request';\n",
      ...sources,
    });
    expect(plan.boundary).toMatchObject({
      name: '@tinfra/http-client',
      approval: 'pending',
      dependencies: [],
      allowedModules: [],
    });
    expect(await Bun.file(join(root, 'packages/adapters/http-client/package.json')).exists()).toBe(
      false,
    );
    await writeScaffold(root, plan);
    expect(
      await Bun.file(join(root, 'packages/adapters/http-client/package.json')).json(),
    ).toMatchObject({
      exports: { '.': { import: './dist/index.js' } },
    });
    expect(await Bun.file(join(root, 'packages/adapters/http-client/src/index.ts')).text()).toBe(
      "export { add } from './request';\n",
    );
    await expect(writeScaffold(root, plan)).rejects.toThrow('Target already exists');
  });

  it('proposes a feature only for a registered owner', async () => {
    const root = await fixture();
    const plan = await planScaffold(root, {
      kind: 'feature',
      name: 'request',
      packageName: '@tinfra/core',
    });
    expect(plan.boundary).toMatchObject({
      id: '@tinfra/core/request',
      allowedModules: [],
      approval: 'pending',
    });
    expect(plan.files).toEqual({});
    await expect(
      planScaffold(root, { kind: 'feature', name: 'request', packageName: '@tinfra/unknown' }),
    ).rejects.toThrow('not registered');
  });

  it('writes supplied feature source and its test at the proposed boundary', async () => {
    const root = await fixture();
    const plan = await planScaffold(root, {
      kind: 'feature',
      name: 'request',
      packageName: '@tinfra/core',
      ...sources,
    });
    await writeScaffold(root, plan);
    expect(await Bun.file(join(root, 'packages/core/src/request/model.ts')).text()).toBe(
      sources.implementation,
    );
    expect(await Bun.file(join(root, 'packages/core/test/request/request.test.ts')).text()).toBe(
      sources.test,
    );
  });
});

describe('scaffold validation', () => {
  it('refuses to write incomplete or empty source proposals', async () => {
    const root = await fixture();
    const preview = await planScaffold(root, {
      kind: 'package',
      name: 'example',
      profile: 'foundation',
      moduleName: 'project',
    });
    await expect(writeScaffold(root, preview)).rejects.toThrow('without supplied');
    await expect(
      planScaffold(root, {
        kind: 'package',
        name: 'example',
        profile: 'foundation',
        moduleName: 'project',
        ...sources,
        test: '  ',
      }),
    ).rejects.toThrow('must all contain source');
    expect(await Bun.file(join(root, 'packages/example/package.json')).exists()).toBe(false);
  });

  it('rejects unsafe names, existing targets and duplicate package names', async () => {
    const root = await fixture();
    await expect(
      planScaffold(root, {
        kind: 'package',
        name: 'example',
        profile: 'foundation',
        moduleName: 'utils',
      }),
    ).rejects.toThrow('non-generic');
    await expect(
      planScaffold(root, {
        kind: 'package',
        name: 'example',
        profile: 'unknown',
        moduleName: 'project',
      }),
    ).rejects.toThrow('profile');
    await expect(planScaffold(root, { kind: 'package', name: '../escape' })).rejects.toThrow(
      'kebab-case',
    );
    await expect(
      planScaffold(root, {
        kind: 'adapter',
        name: 'core',
        profile: 'adapter',
        moduleName: 'request',
      }),
    ).rejects.toThrow('already registered');
    await Bun.$`mkdir -p ${join(root, 'packages/existing')}`.quiet();
    await expect(
      planScaffold(root, {
        kind: 'package',
        name: 'existing',
        profile: 'foundation',
        moduleName: 'project',
      }),
    ).rejects.toThrow('already exists');
  });
});
