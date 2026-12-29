# 0012 — The `tinfra` object: composition, scopes and runner independence

Status: accepted by the maintainer in discussion on 2026-12-05; implementation follows the order below, each step in its own pull request.

## Context

The spec fixes `tinfra.config.ts` as the composition root (§4.3) and an explicit, scoped capability registry (§9). The resource engine of ADR 0010 exists, but users still compose a project with the narrower `defineTestConfig`. Teams also need to describe infrastructure in different ways (code, an existing Docker Compose file, endpoints that already exist) and to run the same tests from different runners.

Precedents reviewed: Playwright `test.extend` and Vitest `test.extend` (an immutable, typed chain of fixtures), Fastify `decorate` (attach at composition time, duplicate names in the same context throw, dependencies are checked before boot, shared mutable request objects are forbidden), Testcontainers and Tilt (Compose delegated to the real `docker compose`), .NET Aspire (code-first model, references by object, tests that start the application as separate processes and cannot substitute services inside them).

## Decision

### The object

`tinfra` is exported by the `tinfra` package. It is an **immutable root**: every method returns a new, more specific value and nothing is ever mutated, so importing `tinfra` registers nothing globally.

```ts
import { tinfra, ref, service } from 'tinfra';

export default tinfra
  .use(docker()) // capability: where containers run
  .bind('db', postgres({ image: 'postgres:17' }))
  .bind('api', ({ db }) =>
    // `db` is a typed handle
    service({
      run: { command: ['./bin/api'], port: 8080 },
      ready: { type: 'http', path: '/health' },
      env: { DATABASE_URL: ref(db, 'url') },
    }),
  )
  .value('clock', () => fixedClock('2026-01-01'), { scope: 'test' });
```

| Method                             | Meaning                                                                                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `use(plugin)`                      | Registers a capability or importer (`docker()`, `compose(...)`). Explicit, never an import-time effect.                                                      |
| `bind(name, definition, options?)` | Declares a named resource. `definition` is a resource or a factory that receives the handles bound so far. `options.contract` gives the test a typed client. |
| `value(name, factory, options)`    | Declares a value built in the test process. `options.scope` is `'session' \| 'suite' \| 'test'`; `options.needs` lists the bindings the factory receives.    |
| `with(overrides)`                  | Returns a child that explicitly redefines names (for another environment or a suite). The parent is unchanged.                                               |
| `start(names, options?)`           | Acquires the named bindings and their transitive prerequisites and returns typed handles; `await using` releases them in reverse order.                      |
| `session(names)`                   | Opens the session scope (below); `suite(names)` and `test(names)` open the shorter ones inside it. It is all a test-runner integration needs.                |

The type of each step accumulates the bindings (`Tinfra<{ db: …; api: … }>`), so `start(['api', 'db'])` returns exactly those handles, an unknown name does not compile, and `ref(db, 'urll')` does not compile either.

### Rules

1. **Names are unique per scope.** `bind`, `value` or `use` of a name or capability that already exists in the same scope is an error at composition time. A child created by `with` may redefine it explicitly; dependents re-point automatically because references are by binding (ADR 0010 amendment). There is no implicit merge and no sealing step: immutability makes both unnecessary.
2. **Dependencies are explicit.** For a resource they are the `ref` calls inside its definition; for a value they are the bindings listed in `needs`, and the factory receives exactly those. They are never inferred from the source of a function (spec §7.1).
3. **Values that change per test are factories.** A direct value is accepted only if it is immutable. A factory runs once per instance of its scope. Shared mutable objects are the failure Fastify forbids for requests and replies.
4. **Where a binding lives.** A binding lives in the test process. Infrastructure resources are acquired by the session scope. To influence a service (a clock, a feature flag) a test passes configuration through `env` or declares a fake service as a resource; it cannot substitute objects inside a running service (the same boundary Aspire documents).
5. **Capabilities.** The container platform is a capability registered with `use`; resources such as `postgres()` ask for it and fail at start with a clear message when none was registered (ADR 0011). Unsupported capabilities are reported, never replaced by a no-op (spec §9).

### Scopes and processes

Scope names are the spec's (§7.3): `session`, `suite` and `test`. In a runner with workers:

- The main process acquires the `session` scope (databases, services) and passes only the **serializable outputs** (URLs and similar) to the workers, as `tinfra test` does today with `provide`.
- `suite` and `test` scopes are created **inside the worker**, which re-imports `tinfra.config.ts` and rebuilds its handles (generated clients, database helpers). Factories therefore never cross a process boundary.

### Runner independence

The core never imports a test runner. A runner integration opens scopes at the right moment and closes them; that is its whole contract.

```ts
// integration sketch
beforeAll(async () => {
  session = await t.session(names);
  suite = await session.suite(names);
});
afterAll(() => suite.close());
// per test:  const scope = await suite.test(names);  …  await scope.close();
```

- `tinfra/vitest` is the first integration (an optional peer; `{ needs: ['api', 'db'] }`). It is rewritten on scopes.
- An integration for `node:test` is the **acceptance criterion** of this design: the same test must run on both without a change in the core. Others (Bun test, Jest) follow demand.
- The same API is available from code, with no CLI and no runner: `await using env = await t.start(['api', 'db'])`.

### Three ways to define the same infrastructure

Code, Compose (ADR 0013) and existing endpoints are three front ends that produce the same environment description. Existing infrastructure is a borrowed resource (`external({ url })`) that Tinfra never starts, resets or deletes. A conformance test must show that equivalent code and Compose definitions give the same services, images, ports and environment (ADR 0013, point 8).

### Packages

Resource factories are grouped by capability, not by vendor: every resource that runs in a container (`postgres`, later others) lives in `@tinfra/containers` next to `docker()`, and `@tinfra/postgres` does not exist. A package per technology would multiply packages and API reports for what is one capability. The generic `container`, `external` and `service` (a local HTTP process) resources live in `@tinfra/runtime`: `@tinfra/http` is the HTTP client adapter and its profile cannot depend on the engine, so `http.service` was not kept; attaching a contract to a service belongs to the `tinfra` object step. `@tinfra/containers` provides the container capability (ADR 0011) and `@tinfra/compose` the importer (ADR 0013). There is no umbrella package of resources.

### Migration

`defineTestConfig`, `defineProject`, the `project()` Vitest fixture, `withEnvironment` and the `@tinfra/core` package were retired once `bind(..., { source, contract })` and `tinfra generate` covered what they did (discovery of a contract from source, typed clients, OpenAPI emission). The example in spec §4.3 is replaced by this shape.

## Order of work

1. `@tinfra/containers` (`docker({ via })`).
2. Resources in code: `service`, `postgres`, `container`, `external`, and the by-binding references of ADR 0010.
3. The `tinfra` object: `use`, `bind`, `value`, `with`, `start`, scopes.
4. `tinfra/vitest` rewritten on scopes.
5. `tinfra introspect` and database types (ADR 0013).
6. `compose()` and its generated types (ADR 0013).
7. `node:test` integration (acceptance of runner independence).

## Implementation notes

Step 2 (done): resources are plain values for `withSession`. The container platform reaches them as a capability: `withSession(env, use, { capabilities: { containers: docker() } })`, which is what `tinfra.use(docker())` will fill in. `container({ image, port, env, ready, expose })` publishes the port on 127.0.0.1, is ready by its `ready` probe: `{ type: 'tcp' }` (the default: the port accepts TCP), `{ type: 'exec', command }` (exits 0 inside) or `{ type: 'http', path }`; `pull` (`missing`, `always`, `never`) says when the image is pulled, derives extra outputs with `expose`, and removes the container when the session ends; `external(outputs)` is borrowed; `service({ command, env, ready })` wraps the existing process provider; `postgres()` is a `container` with a connection `url`. Migrations are not part of `postgres()` yet. The `tinfra` package will re-export `ref`, `service` and the resource factories when the object lands (step 3).

Step 3 (done): `tinfra` is exported by the `tinfra` package with `ref`, `handle`, `container`, `external` and `service` re-exported from `@tinfra/runtime`.

- `bind(name, resource | (handles) => resource)` declares a resource; `bind(name, factory, { scope, needs })` declares a value of scope `session`, `suite` or `test`. A value may only need bindings that live at least as long as it does (checked in the types and again at composition time). Resource factories are evaluated for every resource when a scope opens, so they must be pure descriptions.
- `with(overrides, { use })` redefines bindings by name (and capabilities); the overriding value is not required to have the same outputs in the types, and `plan` reports a missing output naming the binding.
- `start(names)` acquires the names and what they need, opens the three scopes at once and releases in reverse order on `await using`. `session(names)` returns a scope with `values`, `suite(names)`, `test(names)` and `close()` (a suite scope offers `test(names)`, a test scope nothing); a child builds only the values of its own kind and refuses bindings that an enclosing scope did not open. Closing a scope closes its open children first.
- A duplicate name or capability is a composition error at runtime; the types do not reject it. A failure of a service after `start` returned is reported when the scope is disposed.
- `await using` needs TypeScript 5.2 or later and a `lib` that includes `esnext.disposable`; the workspace `tsconfig.base.json` now declares it.
- Type cost, measured with chains of a resource and a value per step: 61 bindings add about 0.13 s to a check, 121 about 0.35 s. Not a blocker.
- Not yet: resources with their own `suite` or `test` scope (a service per file). Data isolation per test or file is covered by `bind(..., { isolate })` for resources that can copy themselves, such as `postgres()`.

Refinements made before any user depended on the API:

- `bind` declares resources only; values are declared with `value(name, factory, { scope, needs })`. `with` takes `{ plugins }`, and a test lists its bindings in `{ needs }`: `use` means plugins only.
- Container resources are one file each, written with `defineContainerResource` in `@tinfra/containers` and checked by `checkResourceSpec` (pinned image, pure `build`, mandatory readiness, outputs, overrides). Users override `image`, `port`, `hostPort`, `env`, `command` and `ready.timeoutMs` on any of them; `hostPort` defaults to a free port chosen by the platform, and the container runtime conformance suite checks that a pinned one is honoured.

Step 4 (done): `tinfra/vitest` exports the runner value `vitest`, used as `t.test(vitest)`, and `tinfra test` runs a config whose default export is a `tinfra` project.

- `tinfra test` calls `t.host()`: it acquires every resource once (or, with `--only=a,b`, only those bindings and their dependencies, and a test that needs another resource fails with `missing_resource`), in its main process, and passes `host.outputs` (plain strings) to Vitest with `provide`. Each worker re-imports the config and attaches with `t.session(names, { outputs })`: nothing is started or released there, and `session` values are built in the worker. A file opens one `suite` scope; each test opens a `test` scope with the bindings of its `use` and closes it when it ends.
- `test(name, { needs: [...] }, fn)`: `fn` receives the bindings, typed, as its only argument (Vitest reads the parameters of a test that uses fixtures, so the context cannot be merged in); `expect` and `onTestFinished` are imported from `vitest`. `skip` and `only` work as in Vitest. Concurrent tests are not offered. Plain Vitest, without `tinfra test`, fails with a message that says so.
- `tinfra generate [name] [--check]` writes `.tinfra/<name>/contract.ts` for every binding that declares a `source` (`bind(name, service, { source })`: Express, Fastify, Fiber or Gin, discovered statically as before); a project with no sources says so. The generated file exports `contract = generated<Client>(…)`, and `bind(name, service, { source, contract })` gives the test a client typed from it. The first run has no `contract` yet (the file does not exist until `tinfra generate` writes it), exactly like `schema` and `introspect`. A config that is not a `tinfra` project is an error that points here. `bind(name, service, { source, openapi: 'docs/api.json' })` also writes a deterministic OpenAPI document and refuses to overwrite a hand-written file.
- `bind(name, service, { contract })` attaches a contract to a service: the test receives `{ url, client }`, with `client` an `@tinfra/http` client typed by the contract (the compiler checks operations and inputs; responses are validated). It is built in the process that runs the test, with a dynamic `import('@tinfra/http')` so importing `tinfra` does not load the adapter. The contract is written or imported by the user, or generated from the source of the service (`tinfra generate`).
- `external()` now types its outputs as `string` instead of the literals it was given.
- Not yet: selecting which resources `tinfra test` acquires (it acquires all), watch mode, and `node:test` (step 7).

Cleanup C (done): readiness is a discriminated probe (`tcp`, `exec`, `http`) for containers and services, with an optional `timeoutMs`; containers take a `pull` policy in every engine; every error a user can trigger is a `TinfraError` with a stable `code` and a `cause` (`ResourceError` and `CycleError` extend it); `bind(name, definition, { timeoutMs })` bounds the acquisition and readiness of one resource, and `with` keeps it.

## Risks

- Accumulating generics can slow type checking when many bindings are chained: measure with a type test before freezing the API.
- Process boundary: handles for `suite` and `test` scopes must be reconstructible in a worker from the re-imported config; values that cannot be rebuilt there are rejected.
- Compose delegates lifecycle to the real `docker compose`, so per-resource control is limited to what the file expresses (ADR 0013).
