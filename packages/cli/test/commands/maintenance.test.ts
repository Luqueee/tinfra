import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { cache, cleanProjects, components as tooling } from 'tinfra/project';
import { scratch } from '../../../../tests/projects/scratch';

const dirs: string[] = [];
const entry = JSON.stringify(resolve('packages/tinfra/src/index.ts'));

async function project(config: (dir: string) => string): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), 'tinfra-clean-'));
  dirs.push(cwd);
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(join(cwd, 'tinfra.config.ts'), config(cwd));
  return cwd;
}

beforeAll(() => void dirs.splice(0));
afterAll(async () => {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

it('removes the containers of a dead run through the project platform and says which', async () => {
  const cwd = await project(
    (dir) => `import { writeFileSync } from 'node:fs';
import { tinfra } from ${entry};
const dead = ${JSON.stringify(`${hostname()}:4194304:1`)};
export default tinfra.use({
  capability: 'containers',
  run: async () => { throw new Error('unused'); },
  listByLabel: async () => [],
  list: async () => [{ id: 'dead', value: dead }, { id: 'foreign', value: 'x' }],
  removeAll: async (ids) => writeFileSync(${JSON.stringify(join(dir, 'removed.txt'))}, ids.join()),
});
`,
  );
  expect(await cleanProjects({ cwd })).toEqual(['dead']);
  expect(await readFile(join(cwd, 'removed.txt'), 'utf8')).toBe('dead');
});

it('explains that a project without a container platform has nothing to clean', async () => {
  const cwd = await project(() => `import { tinfra } from ${entry};\nexport default tinfra;\n`);
  await expect(cleanProjects({ cwd })).rejects.toThrow('No container platform');
});

const bin = resolve(import.meta.dirname, '../../dist/commands/bin.js');
const roots: string[] = [];
const before = process.env['TINFRA_CACHE_DIR'];
afterAll(() => {
  if (before === undefined) delete process.env['TINFRA_CACHE_DIR'];
  else process.env['TINFRA_CACHE_DIR'] = before;
  roots.forEach((root) => rmSync(root, { recursive: true, force: true }));
});

const componentConfig = `import { tinfra } from 'tinfra';
import { defineComponent, defineComponentResource, componentSources } from 'tinfra/adapters';
const resource = (id: string) => defineComponentResource({
  name: id,
  component: defineComponent({
    id,
    source: componentSources.local(),
    manifest: { version: '1.0.0', license: 'MIT', notices: ['NOTICE'], files: ['NOTICE', id] },
  }),
  entry: 'NOTICE',
  outputs: ['url'],
  cwd: import.meta.dirname,
});
export default tinfra.bind('one', resource('one')).bind('two', resource('two'));
`;

/** A locked project with its own cache; `TINFRA_CACHE_DIR` points at that cache afterwards. */
async function componentProject(): Promise<string> {
  const root = scratch('.tinfra-component-cache-');
  roots.push(root);
  writeFileSync(join(root, 'tinfra.config.ts'), componentConfig);
  for (const name of ['NOTICE', 'one', 'two']) writeFileSync(join(root, name), `${name}\n`);
  process.env['TINFRA_CACHE_DIR'] = join(root, 'cache');
  await tooling.lock({ cwd: root, components: await tooling.project({ cwd: root }) });
  return root;
}

const cli = (cwd: string, ...args: string[]) => {
  const run = spawnSync(process.execPath, [bin, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, TINFRA_CACHE_DIR: join(cwd, 'cache'), NO_COLOR: '1' },
    timeout: 60_000,
  });
  return { status: run.status, output: run.stdout + run.stderr };
};

async function pulled(root: string, bindings?: readonly string[]) {
  process.env['TINFRA_CACHE_DIR'] = join(root, 'cache');
  const components = await tooling.project({ cwd: root, ...(bindings && { bindings }) });
  return cache.pull({ cwd: root, components });
}

it.each([
  ['every binding', undefined, []],
  ['the selected bindings', ['two'], ['--only=two']],
])(
  'cache pull without a file prepares what %s runs, as the library does',
  async (_, bindings, flags) => {
    const [library, command] = [await componentProject(), await componentProject()];
    const entries = await pulled(library, bindings);
    const printed = cli(command, 'cache', 'pull', ...flags);
    expect(printed.status, printed.output).toBe(0);
    expect(printed.output.match(/Installed \S+ \S+/g)).toEqual(
      entries.map(({ id, version, identity }) => `Installed ${id}@${version} ${identity}`),
    );
  },
  120_000,
);

it('cache pull rejects a file together with a selection, and an unknown binding', async () => {
  const root = await componentProject();
  const both = cli(root, 'cache', 'pull', 'components.ts', '--only=one');
  expect(both.status).toBe(1);
  expect(both.output).toContain('--only');
  const unknown = cli(root, 'cache', 'pull', '--only=three');
  expect(unknown.status).toBe(1);
  expect(unknown.output).toContain('Unknown binding "three"');
}, 60_000);
