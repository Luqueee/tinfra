# mysql

The same two steps as [database](../database), on MySQL 8: a typed schema read from a real server, and one private copy of the migrated database per test.

**1. Introspect.** `tinfra introspect db` starts the MySQL of `tinfra.config.ts`, runs the migration command declared for it, reads the catalog and writes `.tinfra/db/schema.ts`.

```
bun run example:mysql
```

`mysql()` needs no driver in your config: it carries the one of `tinfra`. Needs Docker and, for your migration tool, the `mysql2` package.

**2. Use the typed client and isolate each test.** `schema.ts` is written by hand so a clean checkout type-checks without Docker (`.tinfra/` is git-ignored); `schema.test.ts` compares it with what `tinfra introspect` just read, so it fails when the migration and the file drift apart. In your project, commit the generated file instead. With the schema declared on `mysql`, `db.client.insert/get/find/count` are typed, and `isolate: 'test'` gives every test its own copy of the migrated database: `isolation.test.ts` inserts a row in one test and finds none in the next, and a foreign-key violation fails with a `ConstraintViolation` of kind `foreignKey`, as on PostgreSQL. MySQL has no native template copy: Tinfra re-creates each table of the migrated template (keys, foreign keys and defaults included) and copies its rows. Views, routines and triggers are not copied.

Things that differ from PostgreSQL:

- The account is `root`: it is the one that may create databases, which isolation needs.
- Without TLS, MySQL 8 may ask for the server public key to authenticate. Tinfra's own connection allows it on loopback, where its containers listen; your own client (`migrate.ts`, the test) needs `allowPublicKeyRetrieval: true` for the same reason.
- `boolean` is `tinyint(1)`: the catalog reports `number` and rows carry `0` or `1`. `bigint` and `decimal` columns arrive as strings; JSON objects and arrays you insert through `db.client.insert` are sent as JSON.
- An insert has no `RETURNING`: Tinfra reads the row back by primary key, so a table without one cannot be inserted into.
