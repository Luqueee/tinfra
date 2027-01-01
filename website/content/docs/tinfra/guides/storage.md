---
title: Test a PostgreSQL or MySQL database
description: Give each test a private copy of a migrated PostgreSQL or MySQL database and query it with a client typed from your schema.
group: Guides
order: 40
---

Use `postgres()` or `mysql()` to run a database server in a container. In this example, Tinfra uses your migrations to prepare a template and gives each test a private copy. A client typed from the database schema lets the test check the rows the application stored.

For other storage models, see [Test a MongoDB database](/guides/mongodb), [Test a Redis-compatible cache](/guides/cache) or [Test object storage](/guides/object-storage).

## Before you start

- Docker running. The first run downloads the database image.
- A project with `"type": "module"` in `package.json`.
- These packages:

```sh title="Terminal"
npm install -D tinfra @tinfra/cli vitest@5 pg @types/pg
```

## Declare the database

`migrate` is your migration command. Tinfra runs it on the host with the database URL in `DATABASE_URL`, so a tool that reads that variable works unchanged, for example `migrate: ['npx', 'prisma', 'migrate', 'deploy']`.

If you cancel a migration, Tinfra also tries to stop the processes the command started. On macOS and Linux, it must confirm they stopped before the cleanup deadline. Otherwise the error lists the cancellation first and the cleanup failure second, even if the processes have since exited. With a cleanup timeout of zero, Tinfra sends the stop signals without waiting. Check for a running migration before retrying.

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

Here, a script that creates one table stands in for your migration tool:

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

## Generate the schema

The typed client needs to know your tables. To generate that description, Tinfra starts a fresh database, migrates it, reads its catalog and writes the schema file:

```sh title="Terminal"
npx tinfra introspect db
```

```text title="Output"
[success] Wrote …/.tinfra/db/schema.ts
```

The elided start of the path is your project directory. Commit the file so tests can import it, and keep formatters from rewriting it.

Your configuration can import `./.tinfra/db/schema` before the file exists: `introspect` loads it with an empty schema and writes the file. Write that import as a relative path.

## Turn on isolation

By default, every test in a session would share one database. Declare the schema on `postgres` and add the binding options: with `isolate: 'test'`, Tinfra migrates a template database once and copies it for each test.

```ts title="tinfra.config.ts" {3,10}
import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { postgres } from 'tinfra/resources';
import { docker } from 'tinfra/engines';
import { schema } from './.tinfra/db/schema';

export default tinfra.use(docker()).bind(
  'db',
  postgres({
    migrate: [process.execPath, fileURLToPath(new URL('./migrate.ts', import.meta.url))],
    schema,
  }),
  { isolate: 'test', keep: 'on-failure' },
);
```

| Option               | Effect                                            |
| -------------------- | ------------------------------------------------- |
| `isolate: 'test'`    | One database per test                             |
| `isolate: 'suite'`   | One database per test file                        |
| `keep: 'on-failure'` | Keeps the copy of a failed test and lists its URL |

PostgreSQL isolation needs PostgreSQL 13 or later and a role that may create databases.

Without `isolate`, Tinfra runs `migrate` once on the new shared database after it becomes ready and before a service that depends on it starts. With `isolate`, it runs the command only on the template. The copies inherit the result. Don't also run that migration as a `job`.

## When the data already exists

A new container can still open an old database. For example, a writable mount from the host can keep the data between sessions. Tinfra refuses to run `migrate: ['./migrate']` when it can't tell whether the database is new.

If Tinfra owns the database and your migration tool keeps a history and locks out concurrent migrations, use `migrate: { command: ['./migrate'], history: 'migrator' }`. Your tool is responsible for making it safe to run again. Tinfra doesn't check its history or retry a failed migration.

Tinfra never runs a migration on a borrowed database. To [generate or check the schema](/reference/cli#introspect), use a disposable database. Even `--check` needs to prepare the database before it can compare the schema, so it refuses a migration on data that might already exist.

## Write the test

```ts title="users.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('persists a user', async ({ db }) => {
  await db.client.insert('users', { id: 1, name: 'Ana' });
  expect(await db.client.get('users', 1)).toMatchObject({ name: 'Ana' });
  expect(await db.client.find('users', { name: 'Ana' })).toHaveLength(1);
});

test('starts empty', async ({ db }) => {
  expect(await db.client.count('users')).toBe(0);
});
```

```sh title="Terminal"
npx tinfra test
```

```text title="Output"
[start] Starting resources
[success] Ready: resources start when a test asks for them
…
 Test Files  1 passed (1)
      Tests  2 passed (2)
```

The first test shows that a row written through the client can be read back from the real server, using the table your migration created. The second runs after it in the same file and finds no rows, so the insert did not carry over into its copy. Neither test exercises your application's own queries.

The client has four methods:

| Method                 | Does                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| `get(table, key)`      | One row by primary key. A composite key is an object: `get('memberships', { user_id: 1, team: 'core' })` |
| `find(table, filter)`  | Rows whose columns equal the filter, ordered by primary key                                              |
| `count(table, filter)` | Number of matching rows                                                                                  |
| `insert(table, row)`   | Inserts and returns the stored row. Columns with a default can be omitted                                |

There is no update or delete. A broken constraint throws `ConstraintViolation` with a `kind` such as `foreignKey`, so a test can assert on which rule rejected the write. After a migration changes the schema, run introspection again.

A copy is normally discarded with its test. When a test fails, `keep: 'on-failure'` retains its copy and lists the URL:

```text title="Output"
[warn] Kept after failed tests:
  postgres://postgres:tinfra@127.0.0.1:33148/tinfra_61feb053494141cd_ce751b0410e5
```

In an interactive terminal, connect to the displayed URL before pressing Enter. Tinfra waits until then to release the session. Without a terminal, as in CI, the session ends without pausing for inspection.

## Check for drift in CI

A committed schema file can fall behind your migrations. `--check` compares it with a freshly migrated database and writes nothing:

```sh title="Terminal"
npx tinfra introspect db --check
```

```text title="Output"
[success] Up to date …/.tinfra/db/schema.ts
```

When they differ, the command fails and lists what changed, table by table, such as `users.bio: nullable false -> true`.

## Use MySQL

The workflow is the same. Install `mysql2` instead of `pg`, replace `postgres` with `mysql` in the config and connect with `mysql2` in the migration:

```ts title="migrate.ts"
import { createConnection } from 'mysql2/promise';

const connection = await createConnection({
  uri: process.env.DATABASE_URL,
  allowPublicKeyRetrieval: true,
});
await connection.query('CREATE TABLE IF NOT EXISTS users (id int PRIMARY KEY, name text NOT NULL)');
await connection.end();
```

`allowPublicKeyRetrieval` lets a MySQL 8 client log in over loopback without TLS. Configure your own migration tool the same way. The test file stays as it is, but these limits apply:

- Isolation uses the `root` account and recreates tables, keys, foreign keys and defaults, then copies rows. Views, routines and triggers are not copied.
- `insert` needs a primary key, because Tinfra reads the row back after inserting it.
- `tinyint(1)` is a number, 0 or 1. `bigint` and `decimal` values arrive as strings.

## See it run

[tinfra-demo:real-infrastructure]

## Troubleshoot

If introspection fails, check that Docker is reachable and that the database driver is installed, then read the error from the migration itself. If `--check` fails, run introspection again and review the difference before committing it. An isolation error can mean that the role is not allowed to create databases.

For parallel files, follow [Isolate PostgreSQL databases in Vitest](/recipes/parallel-postgres-vitest); options are listed in the [public API](/reference/api) and Docker needs in [requirements](/requirements).

Complete projects: [PostgreSQL](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/database) and [MySQL](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/mysql). To run one, follow [A PostgreSQL database per test](/examples/isolated-postgres).
