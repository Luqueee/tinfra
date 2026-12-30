---
title: 'Isolate PostgreSQL databases in parallel Vitest tests'
description: 'Run two Vitest files in parallel against one PostgreSQL server with the same primary keys and no conflicts.'
group: Recipes
order: 200
seoTitle: 'Isolated PostgreSQL databases per test with Vitest | Tinfra'
---

When Vitest runs files in parallel, two tests can insert the same primary key or count each other's rows. Clearing the table with `TRUNCATE` between tests can also remove data that another test is still using.

Set `isolate: 'test'` on the PostgreSQL binding to give each test a private database. During the test run, Tinfra migrates a template once and uses `CREATE DATABASE … TEMPLATE` to copy it on the same server. Each test starts with the schema and any rows created by the migration.

## Requirements

Use Node.js 24 and a running Docker daemon. The PostgreSQL user must have permission to create databases, which the default container user has. Run these commands in an empty directory:

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra @tinfra/cli vitest@5 pg @types/pg
```

## Declare the database

The typed client needs a TypeScript description of the database schema. Start by declaring the PostgreSQL server and the migration that creates the `users` table. Tinfra passes the connection string to `migrate.ts` through `DATABASE_URL`.

```ts title="tinfra.config.ts"
import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { postgres } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra.use(docker()).bind(
  'db',
  postgres({
    migrate: [process.execPath, fileURLToPath(new URL('./migrate.ts', import.meta.url))],
  }),
);
```

```ts title="migrate.ts"
import { Client } from 'pg';

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query(
    'CREATE TABLE IF NOT EXISTS users (id integer PRIMARY KEY, name text NOT NULL)',
  );
} finally {
  await client.end();
}
```

Run introspection to apply the migration to a temporary database and read the resulting schema:

```sh title="Terminal"
npx tinfra introspect db
```

Introspection writes `.tinfra/db/schema.ts`. Replace `tinfra.config.ts` with the configuration below. The `schema` option gives `db.client` its types. The `isolate` option controls the databases used when you run the tests.

```ts title="tinfra.config.ts"
import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { postgres } from 'tinfra/resources';
import { docker } from 'tinfra/engines';
import { schema } from './.tinfra/db/schema';

export default tinfra.use(docker()).bind(
  'db',
  postgres({
    migrate: [process.execPath, fileURLToPath(new URL('./migrate.ts', import.meta.url))],
  }),
  { schema, isolate: 'test' },
);
```

## Write two files that would collide

Both files insert user `1` and expect exactly one row. The names differ so that you can tell the records apart.

```ts title="ana.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('stores Ana as user 1', async ({ db }) => {
  await db.client.insert('users', { id: 1, name: 'Ana' });
  expect(await db.client.count('users')).toBe(1);
});
```

```ts title="bea.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('stores Bea as user 1', async ({ db }) => {
  await db.client.insert('users', { id: 1, name: 'Bea' });
  expect(await db.client.count('users')).toBe(1);
});
```

```sh title="Terminal"
npx tinfra test
```

The summary reports 2 passed files and 2 passed tests. Both inserts succeeded, and each test counted only its own row. Vitest runs files in parallel by default, although the summary alone doesn't establish whether these two tests overlapped.

## Break it

To run the same tests against one database, remove `isolate: 'test'` from the binding options, leaving `{ schema }`. In `postgres()`, add `migrateOn: 'start'` next to `migrate`. By default, the migration runs for introspection and for the isolation template, not when the shared server starts. Without this change, the shared database would have no `users` table.

Run `npx tinfra test` again. Whichever test inserts user `1` second now violates the primary key, even if the files run one after the other. Restore the original configuration before continuing.

## See isolation in a larger example

The repository example below adds a foreign key check. Its tests share one file, so it shows isolation between tests but not between the parallel files used above.

[tinfra-demo:isolated-postgres]

## Trade-offs

Creating a database copy costs more than rolling back a transaction. If the test and the application can share a connection and a transaction, rollback is the cheaper option. With per-test isolation, Tinfra also starts each managed service that depends on `db` for each test so it connects to the right copy.

Use `isolate: 'suite'` to share a copy within a test file. Tests in that file can see each other's changes. Neither setting isolates a shared cache, bucket or external API.

Compare [isolation strategies](/concepts#database-isolation-strategies) and see the [PostgreSQL and MySQL reference](/guides/storage) for configuration details. The [database example](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/database) contains the complete project. For isolation errors, see [Diagnose a failed run](/guides/troubleshooting).
