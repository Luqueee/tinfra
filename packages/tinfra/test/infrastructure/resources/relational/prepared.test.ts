import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { mysqlDriver, postgresDriver } from '../../../../src/infrastructure/drivers';
import { docker } from '../../../../src/infrastructure/engines';
import { mysql, postgres } from '../../../../src/infrastructure/resources';
import type { RelationalDriver } from '../../../../src/runtime/databases';
import { tinfra } from '../../../../src/runtime/environment';

/** Runs against real servers, so it needs Docker. */
const at = (name: string) => JSON.stringify(createRequire(import.meta.url).resolve(name));
/** It cannot run twice on one database: the table it creates is then there already. */
const statements = ['CREATE TABLE prepared (id int)', 'INSERT INTO prepared VALUES (1)'];
const script = (open: string) => [
  process.execPath,
  '-e',
  `(async () => {
     ${open}
     for (const sql of ${JSON.stringify(statements)}) await db.query(sql);
     await db.end();
   })().catch((error) => { console.error(error.message); process.exit(1); });`,
];

const technologies = [
  {
    name: 'postgres',
    resource: postgres,
    driver: postgresDriver,
    migrate: script(`const { Client } = require(${at('pg')});
      const db = new Client({ connectionString: process.env.DATABASE_URL });
      await db.connect();`),
  },
  {
    name: 'mysql',
    resource: mysql,
    driver: mysqlDriver,
    migrate: script(`const { createConnection } = require(${at('mysql2/promise')});
      const db = await createConnection({ uri: process.env.DATABASE_URL });`),
  },
];

const signal = () => new AbortController().signal;

async function tables(driver: RelationalDriver, url: string) {
  await using database = await driver.connect({ url }, { signal: signal() });
  return Object.keys(await database.catalog());
}

async function expectPrepared(driver: RelationalDriver, url: string) {
  await using database = await driver.connect({ url }, { signal: signal() });
  expect(await database.count({ table: 'prepared', where: {} })).toBe(1);
}

describe.each(technologies)('migrating $name', ({ resource, driver, migrate }) => {
  it('prepares a shared server once, however many ask for it at the same time', async () => {
    const project = tinfra.use(docker()).bind('db', resource({ migrate }));
    await using session = await project.runtime.session(['db']);
    const [first, second] = await Promise.all([session.test(['db']), session.test(['db'])]);
    expect(first.values.db.url).toBe(second.values.db.url);
    await expectPrepared(driver, first.values.db.url);
    await first.close();
    await second.close();
  }, 180_000);

  it('prepares each fresh server of its own', async () => {
    const project = tinfra.use(docker()).bind('db', resource({ migrate }), { fresh: 'test' });
    await using session = await project.runtime.session(['db']);
    await using first = await session.test(['db']);
    await using second = await session.test(['db']);
    expect(first.values.db.url).not.toBe(second.values.db.url);
    await expectPrepared(driver, first.values.db.url);
    await expectPrepared(driver, second.values.db.url);
  }, 180_000);

  it('prepares only the template of private copies, never the server or a copy', async () => {
    const project = tinfra.use(docker()).bind('db', resource({ migrate }), { isolate: 'test' });
    await using session = await project.runtime.session(['db']);
    await using first = await session.test(['db']);
    await using second = await session.test(['db']);
    expect(first.values.db.url).not.toBe(second.values.db.url);
    // A second run on a copy would have failed: the table came with the copy.
    await expectPrepared(driver, first.values.db.url);
    await expectPrepared(driver, second.values.db.url);
    const server = new URL(first.values.db.url);
    server.pathname = '/app';
    expect(await tables(driver, server.href)).not.toContain('prepared');
  }, 180_000);
});
