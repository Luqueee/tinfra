---
title: Test a MongoDB database
description: Give each test a fresh MongoDB server and assert on its documents with a built-in client.
group: Guides
order: 41
---

`mongo()` starts MongoDB in a container that Tinfra owns and removes. With `documents`, the test gets a `client` for one database, so you don't need to install a MongoDB library.

## Before you start

- Docker running. The first run downloads the `mongo:7` image.
- A project with `"type": "module"` in `package.json`.

```sh title="Terminal"
npm install -D tinfra @tinfra/cli vitest@5
```

## Declare the database

The `fresh` option sets how long a server, and therefore its data, lasts. `fresh: 'test'` starts a separate server for each test. `'suite'` starts one per test file.

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { mongo } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra.use(docker()).bind('db', mongo({ database: 'app' }), { fresh: 'test' });
```

The `database` is what gives tests their `db.client`. A `mongo()` without it, or a borrowed database, gets no client.

The server has no password and is reachable on `127.0.0.1`. To create a root user, pass both fields: `mongo({ username: 'app', password: 'secret' })`.

## Write the test

```ts title="users.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('stores a user', async ({ db }) => {
  const ana = await db.client.insert('users', { name: 'Ana' });
  expect(await db.client.get('users', ana._id)).toEqual(ana);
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
[success] Ready: no resources
…
 Test Files  1 passed (1)
      Tests  2 passed (2)
```

`Ready: no resources` is expected: no server exists before a test asks for one.

The first test shows that a document written through the client can be read back from a real MongoDB server. The second shows that the document is not visible to the next test. It does not exercise your application's own queries.

Without `fresh`, the tests share one server, so the second test sees the first test's document and fails:

```text title="Output"
 FAIL  users.test.ts > starts empty
AssertionError: expected 1 to be +0 // Object.is equality
```

`isolate`, which copies a PostgreSQL or MySQL database, does not work with MongoDB. Use `fresh` instead. Asking for `isolate` produces this error:

```text title="Output"
[error] Resource "db" cannot be isolated: this kind of resource cannot isolate itself
```

## Validate documents

MongoDB accepts documents of any shape. To catch mistakes, give a collection a [Standard Schema](https://standardschema.dev): it types `insert` and the reads, and the client checks what is written and read. Once you list `collections`, the client's types accept only those names. This example uses Zod (`npm install -D zod`).

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { mongo } from 'tinfra/resources';
import { docker } from 'tinfra/engines';
import { z } from 'zod';

export default tinfra.use(docker()).bind(
  'db',
  mongo({
    database: 'app',
    collections: { users: z.object({ _id: z.string().optional(), name: z.string() }) },
  }),
  { fresh: 'test' },
);
```

Inserting a document without `name` then fails the test:

```text title="Output"
DatabaseError: The document for users does not match its schema: name: Invalid input: expected string, received undefined
```

The schema must also accept what MongoDB returns. For example, MongoDB reads a Node.js `Buffer` back as BSON `Binary`. A schema that only accepts `Buffer` now rejects the insert **before writing**. To store bytes, accept both representations or use `Binary` for both. Tinfra keeps binary subtypes, including UUIDs.

When a schema validates an insert, such as with the MongoDB driver, it works on a copy. Writing to a typed array backed by `SharedArrayBuffer` in that copy does not change the bytes you passed to `insert`, even if validation fails. For a custom driver without `stored`, the client gives the schema your values without making this copy.

The copy protects bytes, not every memory relationship. Views of the same `SharedArrayBuffer` object can share one copy, but two objects over the same memory, such as two separate `structuredClone` results, are copied separately. The copy of a growable buffer has a fixed size: the size the buffer had when copied. Do not write a schema that relies on seeing a write through another view or on the buffer growing.

Omit an optional field rather than passing `undefined` if your schema rejects `null`. The MongoDB client can read an explicit `undefined` back as `null`.

`insert` returns the document as MongoDB stored it. If your schema accepts both `Buffer` and `Binary` unchanged, you get `Binary` from both `insert` and `get`. Before writing, the client checks the schema against what the BSON codec would give back. It cannot predict changes made by the server or a custom `toBSON` method that returns different results on successive calls.

Choose a schema that accepts its own output. A default for a missing field works. You can also convert `Binary` to `Buffer` if storing the result preserves the same bytes and subtype. Adding one to a counter on every validation does not work: the value you read would differ from the value you stored. Tinfra rejects that insert before writing. MongoDB returns `_id` first, so avoid relying on the order of the fields you pass to `insert`.

MongoDB compares the order of fields when matching a whole embedded document. For example, `{ a: 1, b: 2 }` and `{ b: 2, a: 1 }` do not match. A schema can sort those fields into a consistent order, but reversing them on every validation makes the insert fail.

If your schema returns `_id`, keep its type and value. For example, changing `42` to `"42"` would make a filter using the returned ID miss the document. Tinfra rejects the insert instead.

## Client methods and limits

| Method                         | Returns                                                   |
| ------------------------------ | --------------------------------------------------------- |
| `get(collection, id)`          | The document with exactly that `_id`, or `undefined`      |
| `first(collection, filter?)`   | The match with the lowest `_id`, or `undefined`           |
| `one(collection, filter?)`     | The only match; rejects when there is none or are several |
| `find(collection, filter?)`    | Matches in `_id` order                                    |
| `count(collection, filter?)`   | Number of matches                                         |
| `insert(collection, document)` | The stored document, with `_id`                           |

- There is no update, delete or aggregation, and Tinfra runs no migrations.
- A filter compares top-level fields by equality with a string, number, boolean, `null` or `ObjectId`. Operators and dotted paths are rejected.
- A generated `_id` comes back as an `ObjectId`. A string with the same hex digits is a different identity: it does not find that document.
- Only a server that Tinfra starts has a client. An `external` MongoDB belongs to you and has none: connect with your own driver.
