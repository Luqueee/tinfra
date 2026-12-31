import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { Client } from 'pg';
import { expect, it } from 'vitest';
import { docker } from '../../../../src/infrastructure/engines';
import { postgres } from '../../../../src/infrastructure/resources';
import { tinfra } from '../../../../src/runtime/environment';

/** The database of the server itself, which no private copy is. */
const serverDatabase = 'app';

/** Each run adds a row naming the database it ran on, so a copy tells where and how often it ran. */
const migration = `const { Client } = require(${JSON.stringify(createRequire(import.meta.url).resolve('pg'))});
const client = new Client({ connectionString: process.env.DATABASE_URL });
client.connect()
  .then(() => client.query('CREATE TABLE IF NOT EXISTS migrations (database text NOT NULL)'))
  .then(() => client.query('INSERT INTO migrations VALUES (current_database())'))
  .then(() => client.end())
  .catch((error) => { console.error(error); process.exit(1); });`;

type Row = Record<string, string | null>;

async function connect(outputs: Readonly<Record<string, string>>) {
  const client = new Client({ connectionString: outputs['url'] });
  await client.connect();
  return {
    rows: async (query: string) => (await client.query<Row>(query)).rows,
    [Symbol.asyncDispose]: () => client.end(),
  };
}

type Database = Awaited<ReturnType<typeof connect>>;

function text(row: Row | undefined, column: string): string {
  const value = row?.[column];
  if (typeof value !== 'string') throw new Error(`The query answered no ${column}`);
  return value;
}

/** What the server says about itself; the hostname of a container is its short id. */
async function identity(database: Database) {
  const [row] = await database.rows(
    `SELECT current_database() AS database, system_identifier::text AS server,
            pg_read_file('/etc/hostname') AS container FROM pg_control_system()`,
  );
  const container = text(row, 'container').trim();
  expect(container).toMatch(/^[0-9a-f]{12}$/);
  return { database: text(row, 'database'), server: text(row, 'server'), container };
}

const listed = (container: string) =>
  execFileSync('docker', ['ps', '-aq', '--filter', `id=${container}`], {
    encoding: 'utf8',
    timeout: 10_000,
  }).trim();

/** One template and one copy of it, migrated once, on the template and never on the server's own. */
async function expectOneCopy(database: Database, url: string, copy: string) {
  const runs = await database.rows('SELECT database FROM migrations');
  expect(runs).toHaveLength(1);
  const template = text(runs[0], 'database');
  expect(template).not.toBe(copy);
  expect(template).not.toBe(serverDatabase);
  const created = await database.rows(
    `SELECT datname FROM pg_database
      WHERE datname NOT IN ('${serverDatabase}', 'postgres', 'template0', 'template1')`,
  );
  expect(created.map((row) => text(row, 'datname')).toSorted()).toEqual(
    [copy, template].toSorted(),
  );
  const own = new URL(url);
  own.pathname = `/${serverDatabase}`;
  await using server = await connect({ url: own.href });
  expect(await server.rows("SELECT to_regclass('migrations') AS found")).toEqual([{ found: null }]);
}

it('keeps one copy and client across the steps and branches of a script, apart from other sessions', async () => {
  let connected = 0;
  const client = (outputs: Readonly<Record<string, string>>) => {
    connected += 1;
    return connect(outputs);
  };
  const migrate = [process.execPath, '-e', migration];
  const project = tinfra
    .use(docker())
    .bind('db', postgres({ database: serverDatabase, migrate }), { isolate: 'test', client })
    .bind('scratch', postgres(), { fresh: 'test', client })
    .value('ledger', ({ db }) => ({ client: db.client }), { scope: 'test', needs: ['db'] });
  await using lab = await project.start({ needs: [] });
  // Two branches ask for the database first, at once, one of them through what depends on it.
  const [ledger, db] = await Promise.all([lab.get('ledger'), lab.get('db')]);
  expect(ledger.client).toBe(db.client);
  await db.client.rows('CREATE TABLE notes (note text)');
  await db.client.rows("INSERT INTO notes VALUES ('kept')");
  const [scratch, both] = await Promise.all([lab.get('scratch'), lab.get(['db', 'scratch'])]);
  expect(both[0]).toBe(db);
  expect(both[1]).toBe(scratch);
  expect(await lab.get('ledger')).toBe(ledger);
  expect(connected).toBe(2);
  const first = [await identity(db.client), await identity(scratch.client)] as const;
  await expectOneCopy(db.client, db.url, first[0].database);

  const second = await project.run({ needs: [] }, async (_, { get }) => {
    const [other, otherScratch] = await get(['db', 'scratch']);
    expect(other.client).not.toBe(db.client);
    expect(await other.client.rows("SELECT to_regclass('notes') AS found")).toEqual([
      { found: null },
    ]);
    return [await identity(other.client), await identity(otherScratch.client)] as const;
  });
  const servers = [...first, ...second];
  expect(new Set(servers.map(({ server }) => server)).size).toBe(4);
  expect(second.map(({ container }) => listed(container))).toEqual(['', '']);
  // The second session took nothing of the first with it.
  expect(await db.client.rows('SELECT note FROM notes')).toEqual([{ note: 'kept' }]);
  expect(first.map(({ container }) => listed(container))).not.toContain('');
  await lab.close();
  expect(first.map(({ container }) => listed(container))).toEqual(['', '']);
}, 120_000);
