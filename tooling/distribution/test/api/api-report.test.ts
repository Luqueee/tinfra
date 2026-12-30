import { $ } from 'bun';
import { join } from 'node:path';
import { afterEach, expect, it } from 'bun:test';
import { apiDrift, apiReports } from '../../src/api';
import { createTempDirectory } from '../../src/process';

const roots: string[] = [];
async function fixture(): Promise<string> {
  const root = await createTempDirectory('tinfra-api-');
  roots.push(root);
  const put = (path: string, value: string) => Bun.write(join(root, path), value);
  await put('package.json', JSON.stringify({ workspaces: ['packages/example'] }));
  await put(
    'packages/example/package.json',
    JSON.stringify({
      name: 'example',
      exports: {
        '.': { types: './dist/index.d.ts', import: './dist/index.js' },
        './extra': { types: './dist/extra.d.ts', import: './dist/extra.js' },
      },
    }),
  );
  await put('packages/example/dist/index.d.ts', "export type { Value } from './value.js';\n");
  await put('packages/example/dist/value.d.ts', 'export interface Value { value: string }\n');
  await put('packages/example/dist/extra.d.ts', 'export declare const extra: number;\n');
  return root;
}
afterEach(async () => {
  for (const root of roots.splice(0)) await $`rm -rf ${root}`.quiet();
});

it('reports each public entry and detects declaration drift without changing baselines', async () => {
  const root = await fixture();
  const reports = await apiReports(root);
  expect(reports.map((report) => report.baseline)).toEqual([
    'packages/example/etc/index.api.md',
    'packages/example/etc/extra.api.md',
  ]);
  expect(reports[0]?.content).toContain('export interface Value { value: string }');
  expect(await apiDrift(root, reports)).toHaveLength(2);
  for (const report of reports) await Bun.write(join(root, report.baseline), report.content);
  expect(await apiDrift(root, await apiReports(root))).toEqual([]);
  await Bun.write(
    join(root, 'packages/example/dist/value.d.ts'),
    'export interface Value { value: number }\n',
  );
  expect(await apiDrift(root, await apiReports(root))).toEqual([
    'API report drift: packages/example/etc/index.api.md',
  ]);
});

it('distinguishes renamed declarations from unrelated properties with the same spelling', async () => {
  const root = await fixture();
  const dist = join(root, 'packages/example/dist');
  await Bun.write(
    join(dist, 'index.d.ts'),
    "export type { Value as ProjectValue, Result } from './value.js';",
  );
  await Bun.write(
    join(dist, 'value.d.ts'),
    'export interface Value { value: string }\nexport type Result = { Value: Value };',
  );
  const content = (await apiReports(root))[0]?.content;
  expect(content).toContain('export interface ProjectValue { value: string }');
  expect(content).toContain('export type Result = { Value: ProjectValue };');
});

it('rejects missing declarations and obsolete reports', async () => {
  const root = await fixture();
  const reports = await apiReports(root);
  await Bun.write(join(root, 'packages/example/etc/removed.api.md'), 'old');
  expect(await apiDrift(root, reports)).toContain(
    'Obsolete API baseline: packages/example/etc/removed.api.md',
  );
  await $`rm ${join(root, 'packages/example/dist/value.d.ts')}`.quiet();
  await expect(apiReports(root)).rejects.toThrow();
});

it('accepts the executable-only CLI and rejects stale library reports for it', async () => {
  const root = await fixture();
  const cli = join(root, 'packages/cli');
  const put = (manifest: object) => Bun.write(join(cli, 'package.json'), JSON.stringify(manifest));
  await Bun.write(join(root, 'package.json'), JSON.stringify({ workspaces: ['packages/cli'] }));
  await put({ name: '@tinfra/cli', exports: {} });
  await expect(apiReports(root)).rejects.toThrow('No public exports');
  await put({ name: '@tinfra/cli', exports: {}, bin: { 'tinfra-cli': './dist/commands/bin.js' } });
  expect(await apiReports(root)).toEqual([]);
  await Bun.write(join(cli, 'etc/index.api.md'), 'retired');
  expect(await apiDrift(root, [])).toEqual([
    'Obsolete API baseline: packages/cli/etc/index.api.md',
  ]);
});
it('fences declarations that contain code blocks with a longer fence', async () => {
  const root = await fixture();
  await Bun.write(
    join(root, 'packages/example/dist/extra.d.ts'),
    '/**\n * ```ts\n * extra();\n * ```\n */\nexport declare const extra: number;\n',
  );
  const content = (await apiReports(root))[1]?.content ?? '';
  expect(content).toContain('````text\n/**');
  expect(content).toContain('export declare const extra: number;\n````');
});

it('lists referenced declarations and leaves out helpers no export reaches', async () => {
  const root = await fixture();
  const dist = join(root, 'packages/example/dist');
  await Bun.write(
    join(dist, 'index.d.ts'),
    "export { make } from './make.js';\nexport { x } from 'other';\n",
  );
  await Bun.write(
    join(dist, 'make.d.ts'),
    "import type { Hidden } from './hidden.js';\nexport declare function make(): Hidden;\nexport declare function secret(): void;\n",
  );
  await Bun.write(
    join(dist, 'hidden.d.ts'),
    'export interface Hidden { a: string }\nexport interface Unused { b: string }\n',
  );
  const other = join(root, 'packages/example/node_modules/other');
  await Bun.write(
    join(other, 'package.json'),
    JSON.stringify({ name: 'other', types: 'index.d.ts' }),
  );
  await Bun.write(join(other, 'index.d.ts'), 'export declare const x: number;\n');
  const content = (await apiReports(root))[0]?.content ?? '';
  expect(content).toContain('export declare function make(): Hidden;');
  expect(content).toContain("export { x } from 'other';");
  expect(content).toContain('## Referenced, not exported');
  expect(content).toContain('export interface Hidden { a: string }');
  expect(content).not.toContain('secret');
  expect(content).not.toContain('Unused');
});
