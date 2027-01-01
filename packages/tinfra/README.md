# Tinfra

Integration testing with real infrastructure.

Tinfra manages services, databases and containers for TypeScript integration tests. Use Vitest, `node:test` or `bun:test` to test an application in any language, from a local HTTP server to a group of services that share a database.

[Documentation](https://tinfra.dev/) · [Runnable examples](https://tinfra.dev/examples/catalog/) · [CLI reference](https://tinfra.dev/reference/cli/) · [Coding agents](https://tinfra.dev/ai-agents/) · [Markdown index](https://tinfra.dev/tinfra/llms.txt)

**Experimental.** The API and supported platforms may change before 1.0. Examples in the repository's default branch may be ahead of the published package.

## Run a first test

With Node.js 24, npm and registry access, run this in a directory with no existing `tinfra-demo` entry. You don't need a project, Docker or a global install.

```sh
npx tinfra create demo
cd tinfra-demo
npm test
```

The first command creates a project, installs its dependencies and runs `greeting.test.ts` with `node:test`. Expect `✔ greets over HTTP`. `npm test` repeats the run. See [Run your first test](https://tinfra.dev/first-test/) for the generated files.

## Installation

Use Node.js 24 and an ES module project (`"type": "module"` in `package.json`). For Vitest, install the runner and CLI locally alongside Tinfra:

```sh
npm install --save-dev tinfra @tinfra/cli vitest@5
```

Vitest is the default runner. Keep `tinfra` and `@tinfra/cli` on the same release. A CLI downloaded into a package manager cache [may not find the project's Vitest installation](https://tinfra.dev/guides/troubleshooting/#cannot-find-package-vitest).

For `node:test` or `bun:test`, install only Tinfra. The `tinfra` command uses the invoking package manager to fetch a matching CLI on demand. The first download needs registry access.

```sh
npm install --save-dev tinfra
# Or: pnpm add --save-dev tinfra
# Or: bun add --dev tinfra
```

## Write a Vitest test

In the directory where you want `tinfra.config.ts`, run `npx tinfra add .` to inspect a project without running its code. The command asks before writing a configuration. Review the result before loading it: the configuration runs as code. You still write the test.

To try the example from scratch, create an empty directory, run `npm init -y` and `npm pkg set type=module`, then install the Vitest dependencies above. Save these three files in that directory. If you already have an HTTP service that listens on `PORT`, replace the command and adjust the assertions to match its response.

`server.js`

```js
import { createServer } from 'node:http';

createServer((_, response) => response.end('Hello, Tinfra!')).listen(
  Number(process.env.PORT),
  '127.0.0.1',
);
```

`tinfra.config.ts`

```ts
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';

export default tinfra.bind(
  'api',
  service({
    command: ['node', 'server.js'],
    listen: { env: 'PORT' },
    ready: { type: 'tcp' },
  }),
);
```

`api.test.ts`

```ts
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('greets over HTTP', async ({ api }) => {
  const response = await fetch(api.url);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('Hello, Tinfra!');
});
```

```sh
npx tinfra test
```

Vitest should report one passing test. The callback names `api`, so Tinfra starts the server on an available port when the test asks and waits for a TCP connection before the test runs. The assertions check the HTTP response. Tinfra stops the server when the run ends, including after a failed assertion.

For a server you already manage, [use `http.client` with its base URL](https://tinfra.dev/guides/http-contracts/#send-a-raw-request). Tinfra doesn't reset that server's data. For tests that need a private database, see [PostgreSQL isolation with Vitest](https://tinfra.dev/recipes/parallel-postgres-vitest/). Containerized resources need Docker.

### Project scripts

Add `test:integration` to `package.json` to run the Vitest example. The two generation scripts are optional and only needed for projects with configured sources.

```json
{
  "scripts": {
    "test:integration": "tinfra test",
    "tinfra:generate": "tinfra generate",
    "tinfra:check": "tinfra generate --check"
  }
}
```

Run `npm run test:integration` to start the tests. For `node:test`, change the script to `tinfra test --runner=node:test`. For Bun, import `bunTest` from `tinfra/bun-test` and use `--runner=bun:test` with Bun on your `PATH`.

`npm run tinfra:generate` writes the configured artifacts. `npm run tinfra:check` checks local artifacts without writing them or starting services. Use the equivalent pnpm or Bun commands if needed. `tinfra test --generate` generates before testing.

### PostgreSQL and Redis

With Docker running, a `tinfra.config.ts` can declare both servers:

```ts
import { tinfra } from 'tinfra';
import { postgres, redis } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra.use(docker()).bind('db', postgres()).bind('cache', redis());
```

A test that requests `{ db, cache }` receives `db.url` and `cache.url`. These servers are shared for the session by default and removed when it ends. To reuse a configuration helper, `project.pipe(withCache)` is equivalent to `withCache(project)`. See [Share services between tests](https://tinfra.dev/guides/projects/).

Cleanup has 60 seconds for the whole session, not per resource. To give this project 90 seconds, start the chain with `tinfra.configure({ cleanupTimeoutMs: 90_000 }).use(docker())`. A timeout fails the run. The test runner's own test timeout is separate.

## Integration details

See the [API reference](https://tinfra.dev/reference/api/) for released signatures and the [repository](https://github.com/tinfra-dev/tinfra) for implementation and development instructions. Tinfra is [MIT licensed](https://github.com/tinfra-dev/tinfra/blob/main/LICENSE).

<details>
<summary>Check simulator usage, including failure and cleanup behavior</summary>

### Fail the run when a simulator was not used

If a test redirects requests to a simulator, the test may still pass when the application never calls it. The following `tinfra.config.ts` assumes your `simulator.js` reports its address with `TINFRA_READY`, serves `/health` and returns a JSON array of recorded application requests from `/requests`. Exclude probe requests from that array.

```ts
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';

export default tinfra.bind(
  'discord',
  service({ command: ['node', 'simulator.js'], ready: { type: 'http', path: '/health' } }),
  {
    expect: {
      // The simulator counts what it receives; any resource can be asked in its own way.
      used: async ({ url }) => (await (await fetch(`${url}/requests`)).json()).length > 0,
      reason: 'the application never reached the simulator',
    },
  },
);
```

`used` receives the outputs of the resource and returns whether it was used. Tinfra calls it once, after the tests and before releasing the resource, and only if that binding was started in the run. If it returns `false` or throws, `tinfra test` exits with a non-zero code and prints `Binding "discord" was expected to be used during the session, but it was not: the application never reached the simulator`; a thrown error is shown as its cause. When a test already failed, only that failure is reported and the check is skipped. Outputs are never printed. `expect` cannot be combined with `isolate`, `fresh` or a dependency on one of them. With `start()` or `runtime.session()` the check runs when the scope closes; `session.close({ failed: true })` skips it on a manual session. A check that has not settled within `expect.timeoutMs` (a positive integer in milliseconds, 30 000 by default) counts as not verified, so a hung probe cannot block the release.

</details>

## Public imports

Each domain has its own entry of the same package, and importing one loads only what it needs:

| Import                                                 | What it holds                                                                |
| ------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `tinfra`                                               | The `tinfra` object, `open`, `ref`, `template` and the base errors           |
| `tinfra/resources`                                     | Databases, containers, services, jobs, Compose and `network`                 |
| `tinfra/engines`                                       | `docker`, `testcontainers`, `playwright` and `puppeteer`                     |
| `tinfra/protocols`                                     | HTTP, gRPC and web clients and their errors                                  |
| `tinfra/codegen`                                       | Contracts, generated clients, `artifacts` and source `importers`             |
| `tinfra/project`                                       | The CLI commands as functions, components, the cache, `manifest` and `infra` |
| `tinfra/adapters`                                      | Drivers, source adapters, components and their `conformance` suites          |
| `tinfra/bun-test`, `tinfra/node-test`, `tinfra/vitest` | Integrate the test runner you use                                            |

`@tinfra/cli` provides the executable. `@tinfra/kit` supports scripted setup and readiness checks. `@tinfra/workspaces` runs HTTP services in a workspace managed by a runtime you choose.

Tinfra installs the SDKs for its built-in browser, database and container adapters, but loads them only when used. Installing the package doesn't install Docker, browser binaries or system libraries. The Chromium driver can download a compatible browser on first use.

<details>
<summary>HTTP contracts, browser prerequisites, OpenAPI and TypeSpec</summary>

External components: `defineComponent` from `tinfra/adapters`, and `components.load/lock/build/verify/pack` from `tinfra/project`, turn local files into a verified archive without publishing a package. `componentSources.http`, `.jsdelivr` and `.npm` download components on demand, and `cache.pull/list/verify/remove/prune` keep them verified in one cache for all your projects. See [the guide](../kit/README.md#external-components). `defineComponentResource` runs such a component as a service of your project, without a container; component code is trusted code with your user's privileges, not sandboxed. See [Component services](../kit/README.md#component-services).

`tinfra/protocols` provides the contract types that clients use, and `tinfra/codegen` the portable ones. HTTP
contracts support GET, POST, PUT, PATCH and DELETE, including structured inputs
for paths, queries, headers and bodies and status-specific responses. Portable HTTP
operations reference schema IDs and preserve parameter locations and requiredness;
query arrays use form style with explode true. The OpenAPI importer also accepts
`explode: false` on a scalar query parameter, which sends the same request, and
rejects it on an array.

`contracts.decodeWeb`, from `tinfra/adapters`, validates portable version 1 web contracts at an external-data
boundary. Pages and elements carry stable IDs and provenance; elements have a
semantic locator or an opaque diagnostic. Optional route evidence and associations
remain evidence rather than declared expectations.

On first use of Chromium, the built-in browser drivers reuse a compatible local
browser or cached revision, or download the revision pinned for that driver. The
first download needs network access; warm launches can run offline. Puppeteer
also honors `PUPPETEER_EXECUTABLE_PATH`. Firefox and WebKit remain explicit
Playwright installations. Tinfra does not install missing system libraries.

### Source discovery and generation

Export a `tinfra` project from `tinfra.config.ts`. Bind services with `service()` and
declare a source to discover their HTTP contracts. This configuration assumes an Express application in `server.ts` compiled to `server.js`. The server must report its address, serve `/health` and expose `POST /items`:

```ts
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';

export default tinfra.bind(
  'api',
  service({
    command: ['node', 'server.js'],
    ready: { type: 'http', path: '/health' },
  }),
  {
    source: {
      kind: 'express',
      root: '.',
      entry: 'server.ts',
      operation: { id: 'create', method: 'POST', path: '/items' },
    },
    openapi: 'docs/api.json',
  },
);
```

The `openapi` option requests a copy of the contract in OpenAPI format at `docs/api.json`.
Run `tinfra generate` to write `.tinfra/contracts/api.mjs` and its types; pass
`client: http.bindGenerated()` to `bind` alongside `source` to give tests a client of it.
The configuration never imports a generated file. `tinfra generate
--check` reports missing or stale contracts and OpenAPI documents without writing.
Commit generated contracts and OpenAPI documents, but not `.tinfra/*/source-*.json`
discovery caches. Generation refuses to replace handwritten files at its
contract and OpenAPI output paths. OpenAPI output requires a source.

Every command is also a function of `tinfra/project`, such as `addProject` or `testProjects`, so
scripts need not invoke the CLI; see [Commands from code](https://github.com/tinfra-dev/tinfra/blob/main/packages/kit/README.md#commands-from-code).
The required configuration, discovery and generation tooling is installed with Tinfra.
The project API returns results rather than
setting the caller's exit code; pass an output callback to receive runner output.

For consent-based browser observation, declare a direct service binding with a
fixed port and HTTP readiness check, then set `source: { kind: 'web', driver:
'playwright' }` (or `driver: 'puppeteer'`) without `path`. `tinfra.webBinding(name)`
returns only the configured command, effective working directory, fixed port,
and explicit driver when that metadata is safe to use; it never returns service
environment values or resolves resource references.

A service described by OpenAPI documents can be a source too. `source: { kind: 'openapi', files: [...], roots: [...] }`
joins the documents into one contract that `tinfra generate` writes and `generate --check` compares. The importer rejects
what it cannot represent; list `ignore: ['security', 'headers', 'extensions']` to drop those parts on purpose (send the
credentials with `client: http.bindGenerated({ credentials })`), and `limits` to raise the 20 operations / 128 schemas slice per document.
`mergeContracts`, from `tinfra/codegen`, joins portable contracts programmatically.

With [TypeSpec](https://typespec.io) use `source: { kind: 'typespec', entry: 'main.tsp' }`: the entry is compiled and
imported as the OpenAPI 3.1 it describes, without writing it; `importOpenApi` accepts a `.tsp` file too. Install
`@typespec/compiler`, `@typespec/openapi3` and the libraries your files import in your project: Tinfra does not
download them. Compiling runs the decorators and libraries those files import, so trust them as you trust
`tinfra.config.ts`; `roots` does not limit what the compiler reads. The file must describe one service without
versions, `tspconfig.yaml` is not read, and these sources are compiled on every run instead of cached. Cancelling
generation kills the compiler, and so does taking more than 60 seconds. The importer's limits still apply: declare
`@query(#{ explode: true })` on query arrays and give every response a numeric status. A constraint such as
`@maxLength` on a nullable (`T | null`) property is rejected by the importer's strict schema check.

A response may declare one JSON media type, `application/json` or `application/*+json` such as
`application/problem+json`. Request bodies are `application/json`.

</details>

<details>
<summary>Runner options and HTTP fault injection</summary>

### CLI and Vitest options

`tinfra --help` (or `-h` after any command) prints the usage without starting anything, and an unknown option is an error, not a file filter.

Use `t.test(vitest)` from `tinfra/vitest` to declare tests, then run `tinfra test`; pass file paths or name filters (`tinfra test checkout.test.ts`) to run only those. A `vitest.config.*` in the project directory is loaded (its `include`, `testTimeout` and plugins apply); a `vite.config.*` is not. `tinfra test --only=api` hosts only `api` and what it depends on; a test that needs another resource fails with `missing_resource`.

When one expensive scenario serves many independent checks, `sweep()` from `tinfra/vitest` runs them all and reports every finding in one run: `const s = sweep(); await s.run('health', async () => { … }); s.finish();`. A step that throws is recorded and the next one still runs; `finish()` prints a summary and throws one `AggregateError` (`2 of 5 steps failed: a; b`). Lines go to `console.log`; pass `{ log }` to send them elsewhere.

### Simulate HTTP failures

`network()` declares a local proxy without opening a port. Use `await using net = await open(network({ services }))` to start it without a project. With a project, bind the declaration and each test gets its own controller by default. `ref(net, 'billing')` gives a service the proxy address; the test reads the same address as `net.url.billing`.

`net.survives` repeats what the client does with two clients at once and breaking one call at a time: the service is not reached, its reply is lost, or it answers 503. Then, with nothing broken, it tries small changes to the example. When the client of a broken attempt sees an error it tries again once. After each attempt `check` must hold. The [runnable HTTP retry example](https://tinfra.dev/guides/network-failures/) uses `node:test` and requires no Tinfra project. For a payment service, reuse the attempt ID as the idempotency key and check that the stored charges contain exactly one entry for the requested amount. The report distinguishes duplicate charges after a lost response from concurrent writes and input changes. The network API is a preview and may change in a minor version.

- Raise the timeout of the test: every attempt waits until the application is quiet, which can exceed a five-second timeout. `signal` stops the attempts when the test times out; `bun:test` does not have one, so leave it out there.
- `id` is new in every attempt, and the same when its client tries again. Send it to your application to find later what belongs to the attempt. Attempts leave their data behind.
- `run` fails when it throws or returns a `Response`, or the answer of a typed client, that is not `ok`. A scenario that fails before anything is broken, or an application that never calls the addresses in `url`, rejects with `scenario_failed`; what breaks afterwards rejects with `Fragile`, which has the `report`.
- With two clients at once, a crash fails the test even when `check` holds. A status of 500 or more counts as a crash whether `run` returns the `Response`, throws it or throws an error such as `HttpStatusError` that holds it. So does a client reporting no response, or a `TypeError` like the one `fetch` throws on a closed connection. If you expect a crash, set `allowCrashes: true`. Attempts with a broken call are different: the application may answer 503 while a service is down, so there only `check` decides.
- Small changes replace one number, text, boolean or list of `example` at a time: 0, -1, an empty text, one unit more, and then random values. The application may refuse them, for example with a 409. A crash or a `check` that does not hold is a failure, also with `allowCrashes`, and the rest of that field is left out. There are 100, which take about 15 seconds in a fast application: choose with `changes`, `0` for none. `seed` repeats those of a report.
- `variants: { card: …, voucher: … }` tries more data. `given: (id, data) => …` creates what must exist before; nothing is broken there, and `run` and `check` receive what it returns.
- `patience` (5000 ms) is how long the application may take to recover. Lower it for a fast application without background work.
- A service can be a function, `(request) => Response.json({ paid: true })`. Addresses must be on this machine; to break calls to another one, write `(request) => fetch(…)` yourself. For an application that already has its addresses, fix `ports: { bank: 4101 }`; for one in a container, listen with `host: '0.0.0.0'`, which opens the services to your network while the test runs.
- It breaks one HTTP/1.1 call at a time, with complete bodies: no streaming, WebSocket, gRPC or database connections. Passing does not prove that there are no defects.

### Run two operations at once

`atOnce()` (preview: its API may change in a minor version) sends two different operations at the same time and fails when the result is not what one after the other would leave, whichever goes first. It needs no rule to check, no `network()` and no Tinfra project.

```ts
import { atOnce } from 'tinfra';

test('a team keeps one member', async ({ signal }) => {
  await atOnce({
    given: (id) => createTeam(id, ['ana', 'leo']),
    run: {
      'ana leaves': (id, team) => leave(team, 'ana'),
      'leo leaves': (id, team) => leave(team, 'leo'),
    },
    read: async (id, team) => (await membersOf(team)).map(({ name }) => name),
    signal,
  });
});
```

- `given` creates the data of each attempt. An operation is any function; it is refused when it throws or returns a `Response`, or the answer of a typed client, that is not `ok`.
- `read` returns what a user can see afterwards. It is called as soon as both operations have answered: **if your application finishes work later, `read` must wait for it**, or what that work breaks is not seen. Leave out dates and new identifiers, and return lists in a fixed order. The `id` of the attempt may stay.
- Each order is tried twice, then both at once up to `tries` (100) times. A refused operation is sent once more, so a conflict that works on a second try passes.
- A 409 is a refusal. A status of 500 or more is a crash, even if the operation throws the `Response`. A client reporting no response and a `TypeError` from `fetch` also count as crashes. **A crash fails the test**, even if the result is right. The attempts go on after a crash, so the message can say how often it happened. If your application is expected to crash, set `allowCrashes: true`.
- A client with its own kind of response, such as axios, must return a `Response` with the status that it got. Otherwise the status is not seen.
- Passing does not prove that there are no defects: it says that those attempts, with these two operations and this data, matched an order on this machine. It is the wrong tool when your application is not meant to behave as if one had happened after the other. Attempts leave their data behind.

</details>

<details>
<summary>Selecting bindings, resource lifetimes and service startup</summary>

### Use a project from a script

With a project `t` that declares `api` and `db`, `await using env = await t.start({ needs: ['api'] })` gives you `env.values.api`. Get another binding with `await env.get('db')` or an ordered tuple with `await env.get(['api', 'db'])`. Starting with `needs: []` leaves everything idle until the first request. Leaving the scope closes it; `await env.close()` is the manual alternative.

Use `t.run({ needs: ['api'] }, ({ api }, { get, signal }) => ...)` when one callback owns the work. Finish requests inside the callback: the resources close before `run` returns its result. For manual runner integration, `t.runtime.host()` and `t.runtime.session(names)` control the wider scopes. Use `t.include(compose(...))` to import a stack; `t.use(docker())` installs a capability.

### Selecting bindings and client scope

A resource starts when a test first asks for it. A test asks by destructuring the first argument of its callback, as in `async ({ checkout, sql }) => { … }`, or by listing the names: `{ needs: ['checkout', 'sql'] }`. When Tinfra cannot read the names from the callback and there is no `needs`, the test fails with `needs_required`. `--only` limits what may start.

A file run without `tinfra test` acquires what its tests ask for itself, with the same declarations. A test can also ask while it runs: `test('creates an order', async ({}, { get }) => { … })`. `await get('checkout')` returns the typed binding; `await get(['checkout', 'sql'])` returns an ordered, typed tuple. Requests in one test share acquired dependencies and Tinfra closes them when the test ends.

In a script, two requests for services that depend on the same database wait for one database startup, even when they arrive together. Independent services can start in parallel. Asking for a second Compose service or workspace later in the same run reuses the project or connection. If a service dies after startup, the run fails rather than handing out its old address. A failed job may already have written data, so asking for it again does not run it a second time.

A binding can have a primary `client` and a map of `clients`. Adding `clients: { admin: makeAdmin }` exposes `api.clients.admin` without changing `api.client`. With only named clients, there is no primary. Factories describe a required endpoint with `endpoint: { protocol: 'http', name: 'admin' }`; omitting `name` selects `url` only if it supports the protocol. A service or borrowed resource can declare `endpoints: { url: { protocol: 'http' } }`. Tinfra checks those declarations again on `with` and never guesses a protocol from a URL. See [two clients on one service](https://tinfra.dev/guides/projects/#attach-two-clients-to-one-service).

For a factory client that must not be shared between tests, bind it with
`{ clientScope: 'test', client: async (outputs, { signal }) => ... }`. The
resource still lives in its usual scope; each test creates and disposes its own
primary and named clients. Session and suite values expose the resource outputs, but not the
test-scoped clients. Factories must honor `signal` and clean up any partially
acquired resources when cancelled. Returned clients can implement
`Symbol.asyncDispose` or `Symbol.dispose` for cleanup.
Client factories also receive `outputRoot`: the effective generated-artifact directory, relative to
the project root for a project setting or default, and absolute when supplied by `tinfra test`. In
the latter case `outputProject` identifies the project directory that owns the output.

### Process output and startup order

`startupTimeoutMs` on a binding limits the entire start, including acquisition, readiness and required preparation. Use `ready.timeoutMs` for the check alone. The earlier deadline wins. The old binding option `timeoutMs` is no longer accepted.

A listening socket can open before an application is ready. Use `ready: { all: [{ type: 'log', matches: /Listening/ }, { type: 'http', path: '/health' }] }` to require both a startup message and a successful health request. For alternative checks use `any`. Tinfra checks every branch for support before waiting, remembers log events from this start only, and stops probing on success. See [container readiness](https://tinfra.dev/reference/container-options/#wait-for-readiness) for image health and custom probes.

Every service and job records its output in a file of the session and exposes it as the `log` output.
In a test, `logs(binding).waitFor(/Listening on/)` resolves with the first matching line (already printed
or still to come) and rejects with the end of the log on timeout; `logs(binding).text()` returns all of it.
`observe.output` still receives each line.

`dependsOn: [handle, ...]` on a service, job or container starts those resources first when the service reads none
of their outputs. `serviceWith({ cwd, env, observe, dependsOn })` returns a `service` that applies those settings to
every service it creates (the service's own `env` wins).

`job({ command, env, dependsOn })` runs a command to completion: it is ready when the command exits 0, and fails the
session with the exit status and the end of its output otherwise. Use it for a separate step such as seeding.
Do not declare the same migration as both a job and a database option.

`postgres({ migrate: ['./migrate'] })` and `mysql({ migrate: ['./migrate'] })` run your command on the host once
the new database is ready, before dependents start. With `isolate`, only the private template is migrated.
The command gets `DATABASE_URL`, `DATABASE_HOST`/`_PORT`/`_USER`/`_PASSWORD`/`_NAME` and, for PostgreSQL,
`PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` and `PGDATABASE`.

For owned data that might outlive the session, use `migrate: { command: ['./migrate'], history: 'migrator' }`
only if the migrator tracks history and locks the database itself. Tinfra never migrates borrowed data.
Introspection, including `--check`, refuses a migration on data that may already exist.

`port()` picks a free loopback port but does not reserve the socket. For example, give an earlier resource
`env: { APP_PORT: ref(reserved, 'port') }` and the service `listen: { env: 'PORT', port: ref(reserved, 'port') }`.
If something else has taken the port by then, startup fails instead of silently choosing another port.

</details>

<details>
<summary>gRPC, Redis and MongoDB clients</summary>

### gRPC clients

For a trusted local unary gRPC service on POSIX, import `grpc` from `tinfra/protocols`
and pass an absolute Unix socket path:

```ts
import { grpc } from 'tinfra/protocols';

await using client = grpc.client({
  socketPath: '/run/user/1000/service.sock',
  security: { kind: 'insecure' },
});
```

Use `socketPath` instead of `baseUrl`, not both. The Unix socket transport does
not use TLS or fall back to TCP; the service and socket directory permissions
control local access. Unary calls, deadlines, cancellation and channel
disposal are unchanged. Unix transport is not supported on Windows.

Streaming methods bind the same way and return a handle instead of a promise. `client.bind(method).open(...)`
gives an async iterable for a server stream, `send()` and `finish()` (the single response) for a client stream, and
`send()`, iteration and `end()` for a bidirectional one. `cancel()`, an aborted `signal` or `await using` end the
call quietly with status `CANCELLED` in `done`; a status other than OK throws `StreamCallError` when the call is read.

Given a bound client, the generated `workChannel` descriptor, `botId` and a request handler named `answer`, the streaming loop is:

```ts
const channel = client.bind(workChannel).open({ metadata: { 'x-bot-id': [botId] } });
await channel.send({ requestId, ok: true });
for await (const request of channel) await channel.send(answer(request));
```

Pass `service` (or `services` for several on one channel) to get every method by its local name, as in
`client.register.call(input)`, and use `grpc.bind(Service, { security })` as the client of a resource. `expectCode` asserts
one of the `grpc.status` codes, and `endedBy` says whether your signal or your `timeoutMs` ended a call.

A method found in a descriptor registry at runtime has no field types. `grpc.unary<Req, Res>(registry, 'pkg.Service/Method')`
(and `serverStream`, `clientStream`, `bidiStream`) finds it by its wire name, checks its kind and types it with the request
and reply you declare, for `bind` and `grpc.handle`. The shapes are your statement, not derived from the descriptor. A field
that carries JSON in a string stays a `string`: parse it where you read it.

### Redis and MongoDB clients

A Redis binding with `store: true` also publishes and subscribes: `client.publish(channel, message)` returns how many
subscribers received it, `client.channels('EVENT:*')` lists the channels somebody listens to, and
`await using inbox = await client.subscribe(['EVENT:*'])` resolves once the subscription is confirmed, so a message
published next is not lost; read it once with `for await (const { channel, message } of inbox)`.

`mongo({ username, password })` starts MongoDB, ready when the real server answers `ping`. Bound with
`{ documents: { database: 'app' } }` the test gets `client.insert / get / find / count` on collections, as a short
list checked before the driver (equality filters on top-level fields; no operators, update or delete). Pass
`collections: { bots: botSchema }` (any Standard Schema) to validate inserts and type reads of that collection; the
other collections are plain documents. A generated `_id` comes back as a string.

### gRPC test servers

`grpc.serve` plays the other side inside a test: a server on `127.0.0.1` (no TLS, free port unless `port` is given) that
answers the methods you hand it with `grpc.handle`. It records every call with its metadata and final status, answers
`UNIMPLEMENTED` to the other methods of the same services, and `await using` closes it.

With `grpc` imported from `tinfra/protocols` and your generated unary `register` descriptor, a test can call its own server:

```ts
await using peer = await grpc.serve([grpc.handle(register, () => ({ accepted: true }))]);
await using client = grpc.client({ baseUrl: peer.address, security: { kind: 'insecure' } });
await client.bind(register).call({ name: 'bot' });
const call = await peer.waitFor((item) => item.method.endsWith('/Register')); // call.metadata, call.status
```

Throw `GrpcStatusError(code, message)` from a handler to fail the call with that status. After `GrpcStatusError.is(error)`, read the numeric gRPC status from `error.status.code`. The string `error.code` is always `'grpc_status'`.

</details>

<details>
<summary>CLI diagnostics, source adapters and Go analysis</summary>

### CLI diagnostics and process cleanup

The command reports with levels (`Starting resources`, `Ready: resources start when a test asks for them`, `Wrote ...`), as plain text without a terminal or with `NO_COLOR`; an error prints its message only, and `tinfra --verbose <command>` adds the stack and causes.
Services start once per session. The server prints `TINFRA_READY http://127.0.0.1:<port>` on
stdout, or Tinfra supplies a free port through `listen: { env: 'PORT' }` or an argument in the command
(`service({ command: ['uvicorn', 'app:app', '--port', '{port}'], ready: ... })`). A worker with no
port uses `ready: { type: 'started' }`. Each service runs in its own process group. On Unix, Tinfra
sends `SIGTERM` and gives the group up to 10 seconds to exit. It doesn't own processes that left
the group. Containers also get 10 seconds by default. Change that with
[`stopTimeoutMs`](https://tinfra.dev/reference/container-options/#give-a-container-time-to-stop).
Neither grace period extends the project's cleanup deadline.

### Custom sources and Go analysis

Third-party frameworks can attach an `adapters` array to the default export with
`Object.assign`. Use `defineSourceAdapter` from `tinfra/adapters` to validate,
discover and fingerprint a source; augment `TinfraSources` in `declare module 'tinfra/codegen'`
to type its kind.
Built-in kinds cannot be overridden.

The Go analyzer for Fiber and Gin ships inside `tinfra` as WebAssembly and runs on your machine,
so there is nothing else to install or compile. Analysis on a cache miss still needs a local Go
toolchain, 1.25 or newer, on `PATH`: Tinfra runs `go env` and `go list` in the module and never
downloads a toolchain. A source may set `analyzer` to run its own analyzer executable instead.

The Fiber analyzer follows the app returned by a function called from `main` (`root` must be
the `main` package, such as `cmd/server`) through calls that pass it to functions of the same
module, for `GET`, `POST`, `PUT`, `PATCH` and `DELETE`. A handler may be a declared function or
method, or a call such as `handlers.NewList(deps)` to a factory returning `fiber.Handler` whose
body declares types and then returns a `func(c fiber.Ctx) error`; the factory arguments are
ignored. Middleware before the handler must be a declared factory whose returned closure reads
`Authorization` and ends with `c.Next()`. A registration may sit inside `if x != nil { ... }`
without `else`; any other `if`, loop or `switch` around it is rejected as ambiguous, as are
dynamic paths and groups. A handler may pass the context to a same-module, non-generic helper
only when the helper's body proves its role: effect-only (`Set`, `Append`, `Locals(key, value)`,
no return value; ignored), request-body reader (`Body()` decoded by `json.Unmarshal` into its
`any` destination; the request schema is the destination's static type) or response writer (a
constant status and a Fiber Map literal; analyzed as the handler's own response). Helpers that
read, store or capture the context, generic helpers, methods, other modules, and responses with a
dynamic status or a body taken from a parameter are rejected.

</details>
