import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { external } from '../../../../src/infrastructure';
import type { DatabaseSchema } from '../../../../src/protocols';
import type { SchemaSource } from '../../../../src/runtime';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';
import { renderSchema } from '../../../../src/runtime/environment/introspect/render';
import { runIntrospection } from '../../../../src/runtime/environment/introspect/run';

const schema: DatabaseSchema = {
  users: {
    columns: { id: { type: 'number', nullable: false }, bio: { type: 'string', nullable: true } },
    primaryKey: ['id'],
  },
};
const source: SchemaSource = { introspect: async () => schema };
let dir = '';
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tinfra-introspect-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

it('renders the same text for the same schema, as a typed const', () => {
  const text = renderSchema('db', schema);
  expect(renderSchema('db', schema)).toBe(text);
  expect(text).toContain('as const satisfies DatabaseSchema;');
  expect(text).toContain('"bio": {\n        "type": "string",\n        "nullable": true');
});

it('writes the file, then finds it current; a changed schema is stale and check writes nothing', async () => {
  const target = { name: 'db', dir };
  const first = await runIntrospection(source, {}, target);
  expect(first.stale).toBe(false);
  const path = join(dir, 'db', 'schema.ts');
  expect(await readFile(path, 'utf8')).toBe(renderSchema('db', schema));
  expect((await runIntrospection(source, {}, { ...target, check: true })).stale).toBe(false);
  const changed: SchemaSource = {
    introspect: async () => ({ ...schema, posts: { columns: {}, primaryKey: [] } }),
  };
  const checked = await runIntrospection(changed, {}, { ...target, check: true });
  expect(checked.stale).toBe(true);
  expect(checked.changes).toEqual(['posts: table added']);
  expect(await readFile(path, 'utf8')).toBe(renderSchema('db', schema));
});

it('names the columns and key that drifted, and says when the old file cannot be read', async () => {
  const target = { name: 'db', dir };
  const { path } = await runIntrospection(source, {}, target);
  const changed: SchemaSource = {
    introspect: async () => ({
      users: {
        columns: {
          id: { type: 'string', nullable: false, default: true },
          name: { type: 'string', nullable: false },
        },
        primaryKey: ['id', 'name'],
      },
    }),
  };
  const check = () => runIntrospection(changed, {}, { ...target, check: true });
  expect((await check()).changes).toEqual([
    'users.bio: column removed',
    'users.id: type number -> string',
    'users.id: default false -> true',
    'users.name: column added',
    'users: primary key (id) -> (id, name)',
  ]);
  await writeFile(path, 'export const schema = oops;');
  expect((await check()).changes).toEqual(['the file is not one `tinfra introspect` wrote']);
  expect(await readFile(path, 'utf8')).toBe('export const schema = oops;');
});

it('reports a missing file as stale under check and does not create it', async () => {
  const result = await runIntrospection(source, {}, { name: 'db', dir, check: true });
  expect(result.stale).toBe(true);
  await expect(readFile(join(dir, 'db', 'schema.ts'))).rejects.toThrow('ENOENT');
});

it('Tinfra.introspect reads a bound resource that offers a schema and refuses one that does not', async () => {
  const t = tinfra
    .bind('db', { ...external({ url: 'postgres://db' }), schema: source })
    .bind('plain', external({ url: 'http://x' }));
  const result = await t.introspect('db', { dir });
  expect(result.schema).toEqual(schema);
  expect(await readFile(result.path, 'utf8')).toBe(renderSchema('db', schema));
  await expect(t.introspect('plain', { dir })).rejects.toThrow('offers a schema');
});

it.each([false, true])('never migrates a borrowed database (check: %s)', async (check) => {
  const marker = join(dir, 'migrated');
  const script = `require('node:fs').writeFileSync(${JSON.stringify(marker)}, '')`;
  const migrate = [process.execPath, '-e', script];
  const t = tinfra.bind('db', {
    ...external({ url: 'postgres://staging' }),
    schema: { ...source, migrate },
  });
  await expect(t.introspect('db', { dir, check })).rejects.toThrow(
    '"db" is borrowed and Tinfra must not migrate it',
  );
  await expect(readFile(marker)).rejects.toThrow('ENOENT');
});

it('keeps an owned resource until the schema has been read, then releases it', async () => {
  const order: string[] = [];
  const owned = {
    kind: 'fake',
    config: {},
    inputs: {},
    provider: {
      kind: 'fake',
      ownership: 'owned' as const,
      outputs: ['url'],
      acquire: async () => ({
        outputs: { url: 'fake://db' },
        ready: async () => {},
        release: async () => void order.push('release'),
      }),
    },
    schema: {
      introspect: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        order.push('read');
        return schema;
      },
    },
  };
  await tinfra.bind('db', owned).introspect('db', { dir });
  expect(order).toEqual(['read', 'release']);
});

it('does not prepare an isolated binding, so the migration runs once on the shared database', async () => {
  const calls: string[] = [];
  const isolated = {
    kind: 'fake',
    config: {},
    inputs: {},
    provider: {
      kind: 'fake',
      ownership: 'owned' as const,
      outputs: ['url'],
      acquire: async () => ({
        outputs: { url: 'fake://db' },
        ready: async () => {},
        release: async () => {},
      }),
    },
    schema: source,
    isolation: {
      prepare: async (outputs: Readonly<Record<string, string>>) => {
        calls.push('prepare');
        return { outputs, release: async () => {} };
      },
      fork: async (outputs: Readonly<Record<string, string>>) => ({
        outputs,
        release: async () => {},
      }),
    },
  };
  const t = tinfra.bind('db', isolated, { isolate: 'test' });
  expect((await t.introspect('db', { dir })).schema).toEqual(schema);
  expect(calls).toEqual([]);
  await (await t.runtime.host(['db'], { preload: ['db'] })).close();
  expect(calls).toEqual(['prepare']);
});

function migrated(acquired: string[], extra: object) {
  const database = {
    kind: 'fake',
    config: {},
    inputs: {},
    provider: {
      kind: 'fake',
      ownership: 'owned' as const,
      outputs: ['url'],
      acquire: async () => {
        acquired.push('db');
        return { outputs: { url: 'fake://db' }, ready: async () => {}, release: async () => {} };
      },
    },
    schema: source,
  };
  return Object.assign(database, extra);
}

const append = "require('node:fs').appendFileSync('ran', process.env.DATABASE_URL + ' ')";
const migrate = [process.execPath, '-e', append];

it('migrates a new database once per run, in `cwd`, before reading it', async () => {
  const t = tinfra.bind('db', migrated([], { data: 'new', migrate }));
  await t.introspect('db', { dir, cwd: dir });
  expect(await readFile(join(dir, 'ran'), 'utf8')).toBe('fake://db ');
});

it.each([false, true])(
  'starts nothing that would have to migrate data it cannot call new (check: %s)',
  async (check) => {
    const acquired: string[] = [];
    const history = { command: migrate, history: 'migrator' };
    const kept = migrated(acquired, { data: 'retained', migrate: history });
    const t = tinfra
      .bind('kept', kept)
      .bind('db', ({ kept: before }) =>
        migrated(acquired, { data: 'new', migrate, dependsOn: [before] }),
      );
    for (const name of ['kept', 'db'] as const)
      await expect(t.introspect(name, { dir, check, cwd: dir })).rejects.toMatchObject({
        code: 'migration_failed',
      });
    expect(acquired).toEqual([]);
    await expect(readFile(join(dir, 'ran'))).rejects.toThrow('ENOENT');
  },
);
