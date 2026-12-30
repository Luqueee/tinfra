import { $ } from 'bun';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'bun:test';
import { publicEntries } from '../../src/api/entries';
import { effectLeaks } from '../../src/api/gates/public-effect';
import { readSurfaces } from '../../src/api/gates/surface';
import { createTempDirectory } from '../../src/process';

let root = '';

beforeAll(async () => {
  root = await createTempDirectory('tinfra-surface-');
  const put = (path: string, value: string) => Bun.write(join(root, path), value);
  const dist = 'packages/example/dist';
  await put('package.json', JSON.stringify({ workspaces: ['packages/example'] }));
  await put(
    'packages/example/package.json',
    JSON.stringify({
      name: 'example',
      type: 'module',
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    }),
  );
  await put('node_modules/effect/package.json', '{"name":"effect","types":"./index.d.ts"}');
  await put(
    'node_modules/effect/index.d.ts',
    'export interface Effect<A> { value: A }\ndeclare global { interface Error { effect?: true } }\n',
  );
  await put(
    `${dist}/index.d.ts`,
    [
      "export { load, plain, group } from './load.js';",
      "export type { Shape } from './load.js';",
      "import * as space from './members.js';",
      'export { space };',
    ].join('\n'),
  );
  await put(
    `${dist}/index.js`,
    "import * as space from './members.js';\nexport { space };\nexport const load = () => 1;\nexport const plain = 1;\nexport const group = { plan() {} };\n",
  );
  await put(`${dist}/members.d.ts`, "export { load as run } from './load.js';\n");
  await put(`${dist}/members.js`, 'export const run = () => 1;\n');
  await put(
    `${dist}/load.d.ts`,
    [
      "export declare function load(): import('./report.js').Report;",
      'export declare const plain: Error;',
      'export declare const group: { plan(): void };',
      'export interface Shape { size: number }',
    ].join('\n'),
  );
  await put(
    `${dist}/report.d.ts`,
    "import type { Effect } from 'effect';\nexport type Report = { run: Effect<string> };\n",
  );
});

afterAll(async () => {
  await $`rm -rf ${root}`.quiet();
});

it('finds Effect behind an inferred type of another file, and names the path', async () => {
  const leaks = effectLeaks(root, await publicEntries(root));
  // `Error`, which a dependency augments globally, is not a leak. A namespace group is walked.
  const via =
    "(packages/example/dist/load.d.ts) -> Report (packages/example/dist/report.d.ts) -> Effect from 'effect'";
  const leak = 'reaches Effect. Write the public type in plain TypeScript. Path:';
  expect(leaks.toSorted()).toEqual([
    `example: \`load\` ${leak} load ${via}`,
    `example: \`space\` ${leak} space.run ${via}`,
  ]);
});

it('reads values, type-only names and group members of the built entry', async () => {
  const [surface] = readSurfaces(await publicEntries(root));
  if (!surface) throw new Error('No entry was read');
  const members = (exports: typeof surface.values) =>
    Object.fromEntries([...exports].map(([name, found]) => [name, [...found]]));
  // Both sides see the same groups; other values also carry what every function or number has.
  for (const exports of [surface.values, surface.esm])
    expect(members(exports)).toMatchObject({ group: ['plan'], space: ['run'] });
  expect([...surface.values.keys()].toSorted()).toEqual(['group', 'load', 'plain', 'space']);
  expect([...surface.types]).toEqual(['Shape']);
});
