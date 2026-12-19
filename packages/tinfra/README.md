# tinfra

Install `tinfra` as a development dependency. Use these import paths from the same package:

| Import                                            | Use                                                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------------ |
| `tinfra`                                          | Projects, resources, typed clients, contracts, sources and artifact generation |
| `tinfra/bun`, `tinfra/node-test`, `tinfra/vitest` | Integrate the test runner you use                                              |

`@tinfra/cli` is executable-only. `@tinfra/kit` adds structured setup and probe workflows;
`@tinfra/workspaces` runs HTTP services in the workspaces of a pluggable runtime;
`tinfra` contains portable contracts. Tinfra installs the SDKs for its built-in
browser, database and container adapters, but loads them only when used. It does not
install Docker, browser binaries or operating-system libraries during package installation.

`tinfra` provides protocol contract types and declaration functions. HTTP
contracts support GET, POST, PUT, PATCH and DELETE, including structured inputs
for paths, queries, headers and bodies and status-specific responses. Portable HTTP
operations reference schema IDs and preserve parameter locations and requiredness;
query arrays use form style with explode true.

`decodeWebContract` validates portable version 1 web contracts at an external-data
boundary. Pages and elements carry stable IDs and provenance; elements have a
semantic locator or an opaque diagnostic. Optional route evidence and associations
remain evidence rather than declared expectations.

On first use of Chromium, the built-in browser drivers reuse a compatible local
browser or cached revision, or download the revision pinned for that driver. The
first download needs network access; warm launches can run offline. Puppeteer
also honors `PUPPETEER_EXECUTABLE_PATH`. Firefox and WebKit remain explicit
Playwright installations. Tinfra does not install missing system libraries.

Export a `tinfra` project from `tinfra.config.ts`. Bind services with `service()` and
declare a source to discover their HTTP contracts:

```ts
import { tinfra, service } from 'tinfra';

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
      operation: { id: 'list', path: '/items' },
    },
    openapi: 'docs/api.json',
  },
);
```

The `tinfra` package provides the `tinfra` command. It fetches the matching
`@tinfra/cli` on demand using npm, pnpm or Bun, depending on how the command
was launched. Node.js 24 and the selected package manager are required.
Run `tinfra generate` to write `.tinfra/api/contract.ts`; import its `contract` and
pass it to `bind` alongside `source` to give tests a typed client. `tinfra generate
--check` reports missing or stale contracts and OpenAPI documents without writing.
Commit generated contracts and OpenAPI documents, but not `.tinfra/*/source-*.json`
discovery caches. Generation refuses to replace handwritten files at its
contract and OpenAPI output paths. OpenAPI output requires a source.

Scripts can import `generateProjects`, `checkProjects`, `testProjects` and
`cleanProjects` from `tinfra` without invoking the CLI. The required
configuration, discovery and generation tooling is installed with Tinfra.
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
credentials with `credentials` on `bind`), and `limits` to raise the 20 operations / 128 schemas slice per document.
`mergeContracts` joins portable contracts programmatically.

`tinfra --help` (or `-h` after any command) prints the usage without starting anything, and an unknown option is an error, not a file filter.

Use `lq.test(vitest)` from `tinfra/vitest` to declare tests (`lq.test(nodeTest)` from `tinfra/node-test` for `tinfra test --runner=node:test`, `lq.test(bunTest)` from `tinfra/bun` for `tinfra test --runner=bun`), then run `tinfra test`; pass file paths or name filters (`tinfra test checkout.test.ts`) to run only those. A `vitest.config.*` in the project directory is loaded (its `include`, `testTimeout` and plugins apply); a `vite.config.*` is not. `tinfra test --only=api` hosts only `api` and what it depends on; a test that needs another resource fails with `missing_resource`.

When one expensive scenario serves many independent checks, `sweep()` from `tinfra/vitest` runs them all and reports every finding in one run: `const s = sweep(); await s.run('health', async () => { … }); s.finish();`. A step that throws is recorded and the next one still runs; `finish()` prints a summary and throws one `AggregateError` (`2 of 5 steps failed: a; b`). Lines go to `console.log`; pass `{ log }` to send them elsewhere.

To omit `needs`, opt in with `lq.testing({ inferNeeds: true })` in `tinfra.config.ts`. Declare `const test = lq.test(vitest)` (or use `nodeTest`) in the test file and destructure the bindings in the inline callback: `test('creates an order', async ({ checkout, sql }) => { … })`. Tinfra hosts the inferred dependencies unless `--only` overrides the selection. Use explicit `needs` for callbacks that cannot be analyzed statically.

With `--runner=bun`, Tinfra acquires the resources once and starts `bun test` (`bun` must be on the `PATH`); each file attaches through `TINFRA_OUTPUTS`, as with `node:test`. Bun's own options (`timeout`, `retry`, `repeats`) go next to `needs`, `inferNeeds` works too, and `--logs` and `--redact` behave as with the other runners. Import `expect` and the rest from `bun:test` in the test file.

Outside `tinfra test`, use `test('creates an order', async ({ use }) => { … })`. `await use('checkout')` returns the typed binding; `await use(['checkout', 'sql'])` returns an ordered, typed tuple. Requests in one test share acquired dependencies and Tinfra closes them when the test ends.

To use a project from a script that is not a test (a benchmark, an interactive session), `await lq.run({ needs: ['checkout', 'sql'] }, async ({ use }) => { const [checkout, sql] = await use(['checkout', 'sql']); return …; })` acquires `needs` and what they need, runs the callback with the same typed `use`, returns its value and always releases everything afterwards: after a throw, an abort (`signal`), SIGINT or SIGTERM too. Other bindings are acquired when `use` asks for them. For a session that outlives one callback, `await using lab = await lq.up({ needs: ['checkout'] })` returns `{ use, stop }`; `stop()` releases once however many times it is called, and `await using` calls it. If `tinfra.config.ts` default-exports the project, `run` and `up` are on that export, e.g. `import lq from './tinfra.config'`. They do not read `--logs`; that flag belongs to `tinfra test`.

For a factory client that must not be shared between tests, bind it with
`{ clientScope: 'test', client: async (outputs, { signal }) => ... }`. The
resource still lives in its usual scope; each test creates and disposes its own
client. Session and suite values expose the resource outputs, but not the
test-scoped client. Factories must honor `signal` and clean up any partially
acquired resources when cancelled. Returned clients can implement
`Symbol.asyncDispose` or `Symbol.dispose` for cleanup.
Client factories also receive `outputRoot`: the effective generated-artifact directory, relative to
the project root for a project setting or default, and absolute when supplied by `tinfra test`. In
the latter case `outputProject` identifies the project directory that owns the output.

Every service and job records its output in a file of the session and exposes it as the `log` output.
In a test, `logs(binding).waitFor(/Listening on/)` resolves with the first matching line (already printed
or still to come) and rejects with the end of the log on timeout; `logs(binding).text()` returns all of it.
`observe.output` still receives each line.

`dependsOn: [handle, ...]` on a service, job or container starts those resources first when the service reads none
of their outputs. `serviceWith({ cwd, env, observe, dependsOn })` returns a `service` that applies those settings to
every service it creates (the service's own `env` wins).

`job({ command, env, dependsOn })` runs a command to completion: it is ready when the command exits 0, and fails the
session with the exit status and the end of its output otherwise. Use it for migrations or seeds that other
resources wait for. `postgres({ migrate, migrateOn: 'start' })` (and `mysql`) runs the migration command on the
server itself once it is ready; the command gets `DATABASE_URL`, `DATABASE_HOST`/`_PORT`/`_USER`/`_PASSWORD`/`_NAME`
and, for PostgreSQL, `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` and `PGDATABASE`.

`port()` picks a free loopback port before anything that needs it starts, as its `port` output. Pass `ref(reserved,
'port')` to the `env` of every resource that must know it and as the `port` of the service that listens on it, so
a resource that starts earlier can be configured with a port the service has not bound yet.

For a trusted local unary gRPC service on POSIX, import `grpc` from `tinfra`
and pass an absolute Unix socket path:

```ts
import { grpc } from 'tinfra';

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

```ts
const channel = client.bind(workChannel).open({ metadata: { 'x-bot-id': [botId] } });
await channel.send({ requestId, ok: true });
for await (const request of channel) await channel.send(answer(request));
```

A method found in a descriptor registry at runtime has no field types. `grpc.unary<Req, Res>(registry, 'pkg.Service/Method')`
(and `serverStream`, `clientStream`, `bidiStream`) finds it by its wire name, checks its kind and types it with the request
and reply you declare, for `bind` and `grpc.handle`. The shapes are your statement, not derived from the descriptor. A field
that carries JSON in a string stays a `string`: parse it where you read it.

A Redis binding with `store: true` also publishes and subscribes: `client.publish(channel, message)` returns how many
subscribers received it, `client.channels('EVENT:*')` lists the channels somebody listens to, and
`await using inbox = await client.subscribe(['EVENT:*'])` resolves once the subscription is confirmed, so a message
published next is not lost; read it once with `for await (const { channel, message } of inbox)`.

`mongo({ username, password })` starts MongoDB, ready when the real server answers `ping`. Bound with
`{ documents: { database: 'app' } }` the test gets `client.insert / get / find / count` on collections, as a short
list checked before the driver (equality filters on top-level fields; no operators, update or delete). Pass
`collections: { bots: botSchema }` (any Standard Schema) to validate inserts and type reads of that collection; the
other collections are plain documents. A generated `_id` comes back as a string.

`grpc.serve` plays the other side inside a test: a server on `127.0.0.1` (no TLS, free port unless `port` is given) that
answers the methods you hand it with `grpc.handle`. It records every call with its metadata and final status, answers
`UNIMPLEMENTED` to the other methods of the same services, and `await using` closes it.

```ts
await using peer = await grpc.serve([grpc.handle(register, () => ({ accepted: true }))]);
await using client = grpc.client({ baseUrl: peer.address, security: { kind: 'insecure' } });
await client.bind(register).call({ name: 'bot' });
const call = await peer.waitFor((item) => item.method.endsWith('/Register')); // call.metadata, call.status
```

Throw `GrpcStatusError(code, message)` from a handler to fail the call with that status.

The command reports with levels (`Starting resources`, `Ready: db, api`, `Wrote ...`), as plain text without a terminal or with `NO_COLOR`; an error prints its message only, and `tinfra --verbose <command>` adds the stack and causes.
Services start once per session. The server prints `TINFRA_READY http://127.0.0.1:<port>` on
stdout, or the command or `env` holds `{port}` and Tinfra hands over a free port, in any language
(`service({ command: ['uvicorn', 'app:app', '--port', '{port}'], ready: ... })`). A worker with no
port uses `ready: { type: 'started' }`. Each service runs in its own process group and release
stops the whole group; Tinfra does not own processes that left it.

Third-party frameworks can attach an `adapters` array to the default export with
`Object.assign`. Use `defineSourceAdapter` from `tinfra` to validate,
discover and fingerprint a source; augment `TinfraSources` to type its kind.
Built-in kinds cannot be overridden. Fiber and Gin analysis on a cache miss
requires Go 1.25, even with a prebuilt helper.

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
