# 0013 — Infrastructure importers and database types

Status: accepted by the maintainer in discussion on 2026-12-05; implemented after the `tinfra` object (ADR 0012, steps 5 and 6).

## Context

Infrastructure is often already described in a `docker-compose.yml`, and tests need typed access to databases. A Compose file says which services exist, their images, ports, environment, `depends_on` and healthchecks. It says nothing about the **schema** of a database or the **HTTP contract** of a service, so Compose alone cannot produce clients. Two separate sources are needed: Compose for topology, and a schema source for data.

Precedents: Testcontainers and Tilt run the real `docker compose` and merge files with Compose's own rules; Tilt accepts an inline fragment as an override. `kysely-codegen` and `supabase gen types` introspect a live database.

## Decision: `@tinfra/compose`

`compose(files, options?)` is an importer (`Importer` of `@tinfra/runtime`: a set of named resources) registered with `tinfra.use`, which binds every service under its name. It is a hybrid: **static analysis for types and wiring, the real `docker compose` for execution.**

1. **Static analysis never acquires anything.** The YAML is parsed (no containers, no network). The result is the topology and a generated file `.tinfra/<name>/infra.ts` with the service names and their outputs (`tinfra compose <name> <file>...`), so `db` and `ref(db, 'port')` are typed through `compose<Infra>(...)`. It is a versioned artifact like the generated schemas; `tinfra compose <name> <file>... --check` fails when it is stale.
2. **Execution is delegated.** A session starts the stack with `docker compose` under the project name `tinfra-<session>` and ends with `down -v`. Published ports are read with `docker compose port`; a service exposes `host` and, when it publishes ports, `port` (the first) and `port<container>`. The stack is an owned resource; ownership is checked by the project label, not by name.
3. **Merging follows Compose's documented rules.** Several files and inline fragments (`compose(['compose.yaml', { services: { db: { image: 'postgres:16' } } }])`) are merged with the `yaml` library (maps merge, sequences append, `!override` replaces, `!reset` removes) and the merged files are handed unchanged to `docker compose` at execution. Tinfra analyzes the input itself, so static analysis needs no Docker; the price is that the merge is implemented here and may diverge from Compose in cases the subset does not cover.
4. **Hints use `x-tinfra`.** Compose extension fields carry what Compose cannot say (`schema` source of a database, discovery `source` of an HTTP service) in the same file.
5. **Readiness** is the service healthcheck; without one, a TCP check on the published ports. A Tinfra readiness for an individual service is not available in this mode.
6. **Parallel sessions.** A pinned host port (`5432:5432`) collides across sessions, so Tinfra always generates an override that publishes a random host port (`ports: !override`); a pinned host port in the file is replaced.
7. **Supported subset (v1):** `image`, `ports`, `environment`, `depends_on` (with conditions), `healthcheck`, `command`, `labels`. Anything else produces an explicit diagnostic naming the service and the key (`build` without an image, `profiles`, `extends`, `network_mode: host`, `privileged`, host bind mounts, `secrets`, `configs`); it is never ignored. Variable interpolation reads only variables declared in the importer options or the project `.env`; an undefined variable is an error.
8. **Equivalence.** A fixture written in Compose and the same one written in code give the same services (conformance test). The test (`packages/tinfra/test/project/compose/importer/equivalence.test.ts`) compares image, published container ports and literal environment per service. `depends_on`, healthchecks and `command` are not part of the code-side plan: Compose orders and waits for them itself (`up --wait`), and the code front end expresses dependencies as references between resources.

`compose()` and the code front end are interchangeable and mixable (`tinfra.use(compose(...)).bind('api', ({ db }) => ...)`).

## Decision: database types

1. **Explicit introspection.** `Tinfra.introspect(name, { dir })` (and `tinfra introspect <name>`, a thin wrapper) starts the database resource (owned), runs the migration command declared for it (`postgres({ migrate: [...] })`, with `DATABASE_URL` in its environment), reads the catalog and writes `<dir>/<name>/schema.ts`; `check: true` (`tinfra introspect <name> --check`) compares without writing. It is a separate operation: **static generation and compilation never acquire infrastructure.**
2. **One generated file, a typed value.** `schema.ts` exports `schema`, a `const` object (tables, columns with a TypeScript-level type and nullability, primary keys). Being a value it serves the generator, the runtime helpers and the types: `Row<typeof schema.users>` is the row type. No separate JSON and declaration file: they would repeat the same information and drift.
3. **A resource that holds data says so.** The port is `Resource.schema` (`SchemaSource`: an optional `migrate` command and `introspect(outputs)`); the generator and `Tinfra.introspect` know nothing about PostgreSQL. The PostgreSQL reader uses `pg`, an optional peer loaded on first use, and reads `information_schema`. Another database is one more value that implements the same port.
4. **Generated surface is modest.** Row types per table and helpers for assertions on persisted state and for fixtures: `bind('db', postgres(), { schema })` gives the test a `client` with `get(table, key)`, `find(table, where?)`, `count(table, where?)` (equality filters only) and `insert(table, values)`, typed by the generated `schema` (`SchemaSource.client`). Introspection records which columns the database fills when omitted (`default`) or always computes (`generated`); `insert` makes only the remaining non-null columns required, rejects generated ones, and returns the stored row. Every row is checked against the schema, so a stale `schema.ts` fails with a message that says to introspect again. No ORM: no update, delete or relations. Only resources that Tinfra starts offer a client, so `insert` never writes to a borrowed database. The client is built from a `RelationalDriver` (`@tinfra/runtime`), the port every relational technology implements (PostgreSQL is the first); stores of another kind get their own port. `migrate` runs during introspection and on the template of an isolated binding; `migrate` runs during introspection only, and applying migrations and seeding the test database stay the project's own, explicit declaration.
5. **Other sources.** Parsing migration SQL is rejected (the variety of real SQL makes it fragile). A declared schema file (a dump, Drizzle, Prisma) is an additional source for later.

## Out of scope

Kubernetes, Compose `build:`, `profiles`, `extends` and `include`, other databases than PostgreSQL in the first step, update/delete and relation helpers, remote execution.

## Risks

- Compose is large; the first subset stays small and documented.
- Inside Compose, services talk by service name; from the host, by the published port. The importer rewrites references it controls; a service started by Tinfra outside Compose must receive the published address.
- A compose file can mount the host or ask for privileges. Mutating targets is forbidden by spec §7, so the default policy is restrictive and violations are diagnostics.
