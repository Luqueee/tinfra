---
title: Test databases, caches and object storage
description: Test PostgreSQL and MySQL databases, Redis-compatible caches and object storage with Tinfra resources and isolation options.
---

Choose the resource your test actually needs: a typed SQL client for database assertions, a fresh Redis-compatible server for cache tests, or an existing object-storage endpoint with its native client. Isolation and cleanup depend on who owns each resource. See the [PostgreSQL example](/docs/examples/isolated-postgres/) for a test-isolated database in action.

## PostgreSQL and MySQL

Install Docker and your migration tool's database driver (`pg` for the PostgreSQL example, `mysql2` for MySQL). Declare a migration command that reads `DATABASE_URL`; Tinfra runs it against a fresh database during introspection and against the template used for isolation.

```ts
// tinfra.config.ts
import { fileURLToPath } from 'node:url';
import { tinfra, docker, postgres } from 'tinfra';
import { schema } from './.tinfra/db/schema';

export default tinfra.use(docker()).bind(
  'db',
  postgres({
    database: 'app',
    migrate: [process.execPath, fileURLToPath(new URL('./migrate.ts', import.meta.url))],
  }),
  { schema, isolate: 'test', keep: 'on-failure' },
);
```

Run `tinfra introspect db` to start the database, apply migrations and generate `.tinfra/db/schema.ts`. Commit the generated schema and use `tinfra introspect db --check` in CI to detect drift without rewriting it. On a first setup where the generated import does not yet exist, initially bind without `schema`, introspect, then add the import and binding option. Keep formatters from rewriting generated files.

With a `users` table matching the example, bind Vitest to the project and request the database. Run `tinfra test`; the assertions check the inserted row through the isolated client:

```ts
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);
test('persists a user', { needs: ['db'] }, async ({ db }) => {
  await db.client.insert('users', { id: 1, name: 'Ana' });
  expect(await db.client.get('users', 1)).toMatchObject({ name: 'Ana' });
  expect(await db.client.count('users')).toBe(1);
  expect(await db.client.find('users', { name: 'Ana' })).toHaveLength(1);
});
```

The typed client offers `get`, `find`, `count`, and `insert`; `find` and `count` use equality filters. Composite keys use an object, for example `get('memberships', { user_id: 1, team: 'core' })`. Inserts may omit generated/defaulted columns; there is no update or delete API. A schema mismatch requires re-introspection. SQL constraint errors expose `ConstraintViolation` and a kind such as `foreignKey`.

`isolate: 'test'` creates a private database per test; `'suite'` uses one per test file. Tinfra migrates a template once and copies it. `keep: 'on-failure'` retains a failed copy and the test runner reports it and waits for Enter so you can inspect it. Without isolation, migrations do **not** run automatically when the database starts: run them in your setup. PostgreSQL isolation needs PostgreSQL 13+ and a role allowed to create databases. See the [PostgreSQL example](https://github.com/Luqueee/tinfra/tree/main/examples/database).

For MySQL, replace `postgres` with `mysql` from `tinfra`; the binding and client are the same. MySQL 8 isolation uses a root account and recreates tables, keys, foreign keys and defaults, then copies rows; views, routines and triggers are not copied. MySQL inserts require a primary key because the row is read back after insertion. `tinyint(1)` is a number (0 or 1), and `bigint` and `decimal` values arrive as strings. MySQL 8 clients connecting without TLS on loopback may require `allowPublicKeyRetrieval: true`; configure your migration tool accordingly. See the [MySQL example](https://github.com/Luqueee/tinfra/tree/main/examples/mysql).

If introspection fails, check Docker access, migration command and driver installation, then inspect the migration's error. If `--check` fails, regenerate and review the schema. Isolation failures can indicate missing database-creation privileges.

## Redis-compatible caches

With Docker available, Redis, Valkey and Dragonfly use the same Redis-protocol client. Bind a disposable cache with `store: true` to make the client available:

```ts
import { tinfra, docker, redis } from 'tinfra';

export default tinfra.use(docker()).bind('cache', redis(), {
  store: true,
  fresh: 'test',
});
```

```ts
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);
test('expires sessions', { needs: ['cache'] }, async ({ cache }) => {
  await cache.client.set('session:1', 'ana', { ttlSeconds: 60 });
  expect(await cache.client.get('session:1')).toBe('ana');
  expect(await cache.client.count('session:*')).toBe(1);
  expect(await cache.client.delete('session:1')).toBe(true);
});
```

Run the test with `tinfra test`; it checks the stored value, matching key count and deletion. The client also offers `exists`, `keys(pattern?, { limit? })`, `ttl(key)`, `database(n)` and publish/subscribe. `get` returns `undefined` for a missing key; `ttlSeconds` is a positive whole number. `keys` returns every match in the server's order and fails with an error coded `keys_truncated` when more than `limit` keys (1000 by default) match, so a result is never silently cut; pass `partial: true` to get the first `limit` keys instead. `ttl` returns the seconds left, `null` for a key that never expires and `undefined` for a missing key. `database(n)` returns a client for numbered logical database `n` of the same server (Redis `SELECT`), for example `await using other = await cache.client.database(2)`; every `database(n)` call with the same `n` shares one connection, which closes when the last of those clients is disposed or with the client that made it, and rejects an invalid number or a server without numbered databases. `fresh: 'test'` starts a separate server for each test, including services that depend on it; `'suite'` scopes it to a test file. Without `fresh`, a session shares state. `redis({ password: '...' })` enables a password; avoid exposing credentials in logs. See the [cache example](https://github.com/Luqueee/tinfra/tree/main/examples/cache).

## Object storage

Tinfra does not currently provide a built-in S3/object-storage resource or typed bucket client. Run an S3-compatible service through your own Compose file or borrow an existing test endpoint with `external`:

```ts
// tinfra.config.ts
import { external, tinfra } from 'tinfra';

export default tinfra.bind('objects', external({ url: process.env.S3_ENDPOINT ?? '' }));
```

For example, install `@aws-sdk/client-s3` in your project and use test-only credentials in the environment. This test creates and removes its own bucket:

```ts
import { randomUUID } from 'node:crypto';
import {
  S3Client,
  CreateBucketCommand,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  DeleteBucketCommand,
} from '@aws-sdk/client-s3';
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);
test('stores an object', { needs: ['objects'] }, async ({ objects }) => {
  const client = new S3Client({
    endpoint: objects.url,
    region: 'us-east-1',
    forcePathStyle: true,
  });
  const Bucket = `tinfra-${randomUUID()}`;
  const Key = 'hello.txt';
  await client.send(new CreateBucketCommand({ Bucket }));
  try {
    await client.send(new PutObjectCommand({ Bucket, Key, Body: 'hello' }));
    const object = await client.send(new GetObjectCommand({ Bucket, Key }));
    expect(await object.Body?.transformToString()).toBe('hello');
  } finally {
    try {
      await client.send(new DeleteObjectCommand({ Bucket, Key }));
      await client.send(new DeleteBucketCommand({ Bucket }));
    } finally {
      client.destroy();
    }
  }
});
```

Use credentials accepted by your test service, for example the AWS SDK's environment credential provider, and set `S3_ENDPOINT` to its reachable URL. Bucket-creation rules and path-style support vary by provider. If creation or cleanup fails, inspect the endpoint, credentials and provider logs and remove any test bucket that remains.

With borrowed storage, Tinfra will not create, isolate or delete anything for you: never point destructive cleanup at production. A Compose-owned service is removed with its stack, including Compose volumes on `down -v`. Configure credentials via your test environment rather than committing real secrets. See the [Compose example](https://github.com/Luqueee/tinfra/tree/main/examples/compose) for stack setup and [borrowed resources](https://github.com/Luqueee/tinfra/tree/main/examples/object) for `external`.
