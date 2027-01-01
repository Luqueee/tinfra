---
title: A PostgreSQL database per test
seoTitle: 'PostgreSQL test isolation: per test vs per file | Tinfra'
description: Compare per-test and per-file isolation by running the same PostgreSQL tests with both settings.
group: Examples
order: 410
---

The database example includes a test that inserts a user and another that expects an empty table. With a private database per test, both pass in either order without deleting any rows. Sharing a database within the file makes the result depend on which test runs first.

## Before you start

Use Node.js 24 or Node.js 26 and later, Bun 1.5.0 and a running Docker daemon. The first run downloads the PostgreSQL image.

Use a disposable clone because the script deletes the example's `.tinfra` directory when it finishes. The clone follows `main`, which can differ from the release on npm:

```sh title="Terminal"
git clone https://github.com/tinfra-dev/tinfra
cd tinfra
bun install --frozen-lockfile
```

## Run the example

From the repository root, run the database example. The script builds the packages and checks the schema it reads from a migrated database before running the tests.

```sh title="Terminal"
bun run example:database
```

The test summary follows the generated schema:

```text title="Output"
[success] Ready: resources start when a test asks for them
…
 Test Files  2 passed (2)
      Tests  4 passed (4)
```

The schema marks `users.created_at` with `"default": true`. The insert below supplies only an ID and a name because PostgreSQL provides the timestamp.

## Read the two tests

Both tests in this excerpt from `examples/database/isolation.test.ts` request the same binding, `db`:

```ts title="isolation.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('writes to its own database', async ({ db }) => {
  // `created_at` has a database default: it is not passed and comes back in the stored row.
  const ana = await db.client.insert('users', { id: 1, name: 'Ana' });
  expect(ana.created_at).toBeInstanceOf(Date);
  expect(await db.client.count('users')).toBe(1);
});

test('does not see the rows of another test', async ({ db }) => {
  expect(await db.client.count('users')).toBe(0);
});
```

The first test reads back a timestamp and counts one row. The second counts zero because its database is a separate copy of the migrated template. A third test in the file checks that the copies retain their foreign keys: PostgreSQL rejects a membership for a user who doesn't exist.

## Share the database and watch it fail

In `examples/database/tinfra.config.ts`, change `isolate: 'test'` to `isolate: 'suite'` and run the script again. The tests in each file now share a copy. In the order shown above, the second test finds the row the first one inserted:

```text title="Output"
 FAIL  isolation.test.ts > does not see the rows of another test
AssertionError: expected 1 to be +0 // Object.is equality
…
      Tests  1 failed | 3 passed (4)
…
[warn] Kept after failed tests:
  postgres://postgres:tinfra@127.0.0.1:33196/tinfra_a8457b0252de43a3_a312200372c9
```

In an interactive terminal, Tinfra waits for you to inspect the database it kept after the failure. Use the URL from your run, since the port and database name vary. Press Enter to finish, restore `isolate: 'test'` and rerun the example. All four tests should pass.

To set this up in your own project, follow [Test a PostgreSQL or MySQL database](/guides/storage).
