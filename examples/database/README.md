# database

Types and typed reads for a real database, in two steps.

**1. Introspect.** `tinfra introspect db` starts the Postgres of `tinfra.config.ts`, runs the migration command declared for it, reads the catalog and writes `.tinfra/db/schema.ts`: a typed `const` with the tables, columns and primary keys.

```
bun run example:database
```

`tinfra introspect db --check` compares without writing and fails when the file is stale: run it in CI. Commit the generated file, and keep formatters away from `.tinfra/`. Needs Docker and the `pg` package in the project.

**2. Declare the schema.** Pass the generated `schema` to `postgres` and the test gets a typed `client`:

```ts
import { schema } from './schema';

export default tinfra.use(docker()).bind('db', postgres({ migrate: [...], schema }));
```

```ts
test('reads persisted state', async ({ db }) => {
  const ana = await db.client.get('users', 1); // { id: number; name: string; bio: string | null; ... } | undefined
  expect(await db.client.count('users')).toBe(2);
  expect(await db.client.find('users', { bio: null })).toHaveLength(2);
  expect(await db.client.get('memberships', { user_id: 1, team: 'core' })).toBeDefined(); // composite key
});
```

The client has `get(table, key)`, `find(table, where?)` and `count(table, where?)`: equality filters. `insert(table, values)` adds one fixture row and returns it as stored: columns with a database default or identity may be omitted, other non-null columns are required, and `GENERATED ALWAYS` columns are rejected. There is no update or delete. A row that no longer matches the schema fails with a message that says to run `tinfra introspect` again. `migrate` runs during `tinfra introspect`, and on the template of every isolated binding; without `isolate`, apply your migrations to the test database yourself (a `value` of the `session` scope, or your migration tool in the test setup).

**3. Isolate each test.** `isolate: 'test'` in `tinfra.config.ts` gives every test its own copy of the migrated database, so `isolation.test.ts` can write a row in one test and find none in the next. `tinfra test` runs `migrate` once on a template and copies it per test; see `tinfra`. With `keep: 'on-failure'` the copy of a failed test stays: `tinfra test` lists it and waits for Enter so you can connect to it.

Here `schema.ts` is written by hand, so a clean checkout type-checks without Docker (the generated `.tinfra/` is git-ignored, and a committed copy would be a second source of truth). `schema.test.ts` compares it with what `tinfra introspect` just read, so it fails when the migration and the file drift apart; in your project, commit the generated file instead.
