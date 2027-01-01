import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { testProjects } from '../../../src/project';

let cwd = '';
beforeEach(async () => {
  cwd = await mkdtemp(resolve('.tinfra-aliases-'));
  const built = JSON.stringify(join(cwd, 'built'));
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `import { writeFileSync } from 'node:fs';
import { tinfra } from 'tinfra';
export default tinfra.value('used', () => (writeFileSync(${built}, ''), 1), { scope: 'test' });
`,
  );
});
afterEach(() => rm(cwd, { recursive: true, force: true }));

async function run(runner: 'vitest' | 'node:test', output?: string): Promise<void> {
  const [entry, name] =
    runner === 'vitest' ? ['tinfra/vitest', 'vitest'] : ['tinfra/node-test', 'nodeTest'];
  await writeFile(
    join(cwd, 'a.test.mjs'),
    `import { ${name} } from '${entry}';
import t from './tinfra.config.ts';
t.test(${name})('asks', ({ used }) => {});
`,
  );
  await testProjects({ cwd, runner, files: ['a.test.mjs'], ...(output ? { output } : {}) });
}

const json = (file: string, value: object) => writeFile(join(cwd, file), JSON.stringify(value));
const vitestAlias = (folder: string) =>
  writeFile(
    join(cwd, 'vitest.config.mjs'),
    `export default { resolve: { alias: { '#out': new URL('./${folder}', import.meta.url).pathname } } };\n`,
  );

const sources = [
  {
    from: 'the imports of package.json',
    runner: 'node:test',
    file: 'package.json',
    declare: (folder: string) =>
      json('package.json', {
        type: 'module',
        imports: { '#out/*': { types: './types/*', default: `./${folder}/*` } },
      }),
  },
  {
    from: 'the paths of an extended tsconfig',
    runner: 'node:test',
    file: 'base/tsconfig.json',
    declare: async (folder: string) => {
      await mkdir(join(cwd, 'base'), { recursive: true });
      await json('base/tsconfig.json', {
        compilerOptions: { paths: { '#out/*': [`../${folder}/*`] } },
      });
      await json('tsconfig.json', { extends: './base/tsconfig.json' });
    },
  },
  {
    from: 'resolve.alias of the Vitest config',
    runner: 'vitest',
    file: 'vitest.config.mjs',
    declare: vitestAlias,
  },
] as const;

it.each(sources)(
  'refuses an override that $from does not follow, before any resource',
  async ({ runner, file, declare }) => {
    await declare('.tinfra/contracts');
    const message: unknown = expect.stringContaining(
      `of ${join(cwd, file)} points into ${join(cwd, '.tinfra')}, but this run uses ${join(cwd, 'build')}`,
    );
    await expect(run(runner, 'build')).rejects.toMatchObject({ code: 'invalid_options', message });
    await expect(readFile(join(cwd, 'built'))).rejects.toThrow('ENOENT');

    // The same alias is fine without an override.
    await run(runner);
    await readFile(join(cwd, 'built'));
  },
  60_000,
);

it.each(sources)(
  'runs an override that $from already follows',
  async ({ runner, declare }) => {
    await declare('build/contracts');
    await run(runner, 'build');
    await readFile(join(cwd, 'built'));
  },
  60_000,
);

it('runs an override over a package.json and a tsconfig.json that cannot be read', async () => {
  await writeFile(join(cwd, 'tsconfig.json'), '{ "compilerOptions": { "paths": ');
  await run('node:test', 'build');
  await readFile(join(cwd, 'built'));
}, 60_000);
