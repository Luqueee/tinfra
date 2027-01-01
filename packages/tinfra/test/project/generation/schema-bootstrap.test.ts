import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { generateProjects, introspectProject } from '../../../src/project';

const source = resolve(import.meta.dirname, '../../../src');
let cwd = '';
beforeEach(async () => {
  cwd = await mkdtemp(join(import.meta.dirname, '.bootstrap-'));
});
afterEach(() => rm(cwd, { recursive: true, force: true }));

/** A project that imports the schema it has not generated yet, with a catalog read from a file. */
async function project(output = '.tinfra') {
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `import { readFile } from 'node:fs/promises';
import { tinfra } from '${source}/runtime/environment';
import { external } from '${source}/infrastructure';
import { schema } from './${output}/db/schema';
const introspect = async () => JSON.parse(await readFile(${JSON.stringify(join(cwd, 'catalog.json'))}, 'utf8'));
const db = { ...external({ url: 'fake://db' }), schema: { introspect }, tables: Object.keys(schema) };
export default Object.assign(tinfra.bind('db', db), {
  output: ${JSON.stringify(output)},
});
`,
  );
  await catalog('number');
}

const catalog = (type: string) =>
  writeFile(
    join(cwd, 'catalog.json'),
    JSON.stringify({ users: { columns: { id: { type, nullable: false } }, primaryKey: ['id'] } }),
  );

const run = (check = false) => introspectProject({ cwd, name: 'db', check });

it.each(['.tinfra', 'generated'])(
  'generates the schema its own configuration imports, under %s',
  async (output) => {
    await project(output);
    await expect(run(true)).rejects.toThrow('the file does not exist');
    await expect(stat(join(cwd, output))).rejects.toThrow('ENOENT');
    const path = await run();
    expect(path).toBe(join(cwd, output, 'db', 'schema.ts'));
    const first = await readFile(path, 'utf8');
    await run();
    expect(await readFile(path, 'utf8')).toBe(first);
    await catalog('string');
    await expect(run(true)).rejects.toThrow('users.id: type number -> string');
    expect(await readFile(path, 'utf8')).toBe(first);
  },
);

it('regenerates over a file that cannot even be parsed', async () => {
  await project();
  await mkdir(join(cwd, '.tinfra/db'), { recursive: true });
  await writeFile(join(cwd, '.tinfra/db/schema.ts'), 'export const schema = {');
  expect(await readFile(await run(), 'utf8')).toContain('"users"');
});

it('says which command generates a schema the configuration cannot find', async () => {
  await project();
  await expect(generateProjects({ cwd })).rejects.toThrow('run `tinfra introspect db`');
});
