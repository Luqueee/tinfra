## Purpose

Describe composition, selection and lifecycle of declared resources and scoped values. Evidence: `packages/tinfra/test/runtime/environment/tinfra.test.ts`, `packages/tinfra/test/runtime/environment/scopes.test.ts`, `packages/tinfra/test/runtime/execution/session.test.ts` and `examples/README.md`.

## Requirements

### Requirement: Compose and select bindings

A Tinfra environment SHALL support named bindings, symbolic output references and selection of requested bindings together with their dependencies.

#### Scenario: Start a dependent binding

- **WHEN** a caller starts a binding that references another resource
- **THEN** the environment acquires the referenced resource and resolves its output before acquiring the dependent

#### Scenario: Request an unknown binding

- **WHEN** a caller requests an unknown binding
- **THEN** the environment rejects the request before acquiring resources

#### Scenario: Plan an invalid dependency graph

- **WHEN** references form a cycle or name an unknown resource or output
- **THEN** planning reports the invalid reference or cycle before acquisition

### Requirement: Release resources on completion and failure

A session SHALL release acquired resources in dependency-safe reverse order and preserve cleanup failures. An acquisition or readiness failure SHALL trigger cleanup of resources already acquired.

#### Scenario: A later resource fails

- **WHEN** a resource fails after its dependencies were acquired
- **THEN** the session releases the acquired resources rather than leaking them

### Requirement: Scope values

The environment SHALL build values in their declared scope and dispose them at that scope's end, innermost first. A value SHALL NOT depend on a shorter-lived value. A value binding MAY declare `dispose(value)`, which cleans the value up instead of the value's own `[Symbol.asyncDispose]` or `[Symbol.dispose]`.

#### Scenario: Reuse a suite value

- **WHEN** multiple tests use a suite-scoped value
- **THEN** the value is not rebuilt for each test

#### Scenario: Reject invalid scope dependency

- **WHEN** a value declares a dependency with a shorter lifetime than its own
- **THEN** the environment rejects the declaration

#### Scenario: Clean a value up with dispose

- **WHEN** a value binding declares `dispose` and its scope closes, even after a failed test
- **THEN** `dispose` receives the value and runs once, and the value's own disposal method is not called

#### Scenario: Redefine a value in a child

- **WHEN** `with` redefines a value with a new factory
- **THEN** the original `dispose` is not applied to the new value

### Requirement: Integrate test runners

The environment SHALL support runner integrations for Vitest and node:test, with session outputs passed from `tinfra test` to test processes.

#### Scenario: Run an example directly with Vitest

- **WHEN** an example intended for `tinfra test` is run with plain Vitest
- **THEN** it fails because the managed session outputs are unavailable

### Requirement: Respect ownership and cancellation during release

The session SHALL register an owned lease for release as soon as acquisition returns, before waiting for readiness. Borrowed provider leases SHALL NOT be released by the session. Release SHALL use a separate cleanup deadline signal rather than the aborted session signal; failures during release SHALL remain visible alongside the original failure.

#### Scenario: Cancellation after acquisition

- **WHEN** the session is cancelled after an owned resource has been acquired
- **THEN** the session enters cleanup and passes release a separate deadline signal

#### Scenario: Release also fails

- **WHEN** work fails and an acquired resource also fails to release
- **THEN** the reported result retains both the original failure and cleanup failure

#### Scenario: A borrowed resource is selected

- **WHEN** a session ends after using a borrowed provider
- **THEN** the session does not call its lease release

### Requirement: Bound concurrent resource acquisition

The runtime SHALL plan dependencies before acquisition and acquire independent resources within a level concurrently, subject to a positive concurrency limit. A lease reporting failure while work is running SHALL fail the session and initiate cleanup.

#### Scenario: Invalid concurrency

- **WHEN** the configured concurrency is not a positive integer
- **THEN** the runtime rejects it before acquiring resources

Evidence: [ADR 0010](../../../docs/decisions/0010-resource-runtime.md) (proposed), [ADR 0012](../../../docs/decisions/0012-tinfra-object.md), [session implementation](../../../packages/tinfra/src/runtime/execution/session.ts), [session tests](../../../packages/tinfra/test/runtime/execution/session.test.ts). Provider causes are preserved verbatim: providers must avoid putting secrets in them. In-process cleanup does not establish recovery after process or host failure.

### Requirement: Report failures with stable codes

Failures raised by the environment SHALL be `TinfraError` values with a stable snake_case `code`, a human-readable message and, when there is one, the original error as `cause`. Codes include `resource_failed`, `dependency_cycle`, `timeout`, `unknown_binding`, `name_taken`, `scope_violation`, `invalid_binding`, `capability_registered`, `missing_resource`, `missing_schema`, `migration_failed`, `missing_output` and `missing_binary`. This describes implemented behavior (ADR 0010).

#### Scenario: Branch on the failure kind

- **WHEN** a caller starts a binding that does not exist, or two bindings reference each other
- **THEN** the rejection is a `TinfraError` whose `code` is `unknown_binding` or `dependency_cycle` respectively

#### Scenario: Keep the original cause

- **WHEN** a resource fails while it is acquired
- **THEN** the `TinfraError` has code `resource_failed` and carries the original error as `cause`

#### Scenario: A declared executable is missing

- **WHEN** a session starts a service whose `requires` names an executable that is not on its `PATH`
- **THEN** the rejection is a `TinfraError` with code `missing_binary` and nothing has started

### Requirement: Bound readiness per binding

A binding MAY declare `timeoutMs` to replace the readiness deadline of its resource. A resource that is not ready within its deadline SHALL fail with code `timeout`, and the session SHALL release what it already acquired. This describes implemented behavior.

#### Scenario: A slow resource gets a longer deadline

- **WHEN** a binding declares a `timeoutMs` longer than the default of its resource
- **THEN** the session waits that long for readiness before failing

#### Scenario: A resource misses its deadline

- **WHEN** a resource is not ready within its deadline
- **THEN** starting fails with a `timeout` error and acquired resources are released

### Requirement: Open nested scopes for a test run

`Tinfra.session(names)` SHALL open the longest-lived scope of a run and acquire the resources of the requested bindings once. `SessionScope.suite(names)` SHALL open the scope of one test file and `suite.test(names)` or `SessionScope.test(names)` that of one test. Closing a scope SHALL release only what that scope opened, innermost first, and SHALL be idempotent. This describes implemented behavior.

#### Scenario: Share resources across files and tests

- **WHEN** two files each open a suite and each runs several tests against the same session
- **THEN** the resources are acquired once by the session, `suite` values are built once per file and `test` values once per test

#### Scenario: Request a binding the session did not open

- **WHEN** a suite or test names a binding whose resource the session did not acquire
- **THEN** opening the scope fails rather than acquiring that resource again

### Requirement: Pass cancellation to provider ports as options

Provider and container ports SHALL receive their cancellation signal as `{ signal }` in an options object, never as a positional argument: `ContainerRuntime.run(spec, { signal })`, `RunningContainer.exec(command, { signal })`, `RunningContainer.remove({ signal })`, `Lease.ready({ signal })`, `Lease.release({ signal })` and `SchemaSource.introspect(outputs, { signal })`. This describes implemented behavior and lets later options be added without breaking implementers.

#### Scenario: Release receives a signal object

- **WHEN** a session releases an owned lease
- **THEN** `Lease.release` is called with an object whose `signal` is the cleanup deadline signal

#### Scenario: A container is removed

- **WHEN** a container resource is released
- **THEN** `RunningContainer.remove` receives `{ signal }`

### Requirement: Register platform capabilities with plugins

`Tinfra.use(plugin)` SHALL register a platform capability, such as where containers run, under the name the plugin declares in its `capability` field, and SHALL return a new `Tinfra` while leaving the receiver unchanged. Registering a capability that is already registered in the same scope SHALL fail with a `TinfraError` whose code is `capability_registered`. `Tinfra.with(overrides, { plugins })` SHALL let the child it returns replace a capability. This describes implemented behavior (ADR 0012).

#### Scenario: Register a container platform

- **WHEN** a project calls `tinfra.use(docker())`
- **THEN** the returned environment runs its container resources on that platform and the original `tinfra` object has no such capability

#### Scenario: Register the same capability twice

- **WHEN** a second plugin with the same `capability` is registered in the same scope
- **THEN** `use` throws a `TinfraError` with code `capability_registered`

#### Scenario: Replace the platform in a child

- **WHEN** a child is made with `with({}, { plugins: [other] })`
- **THEN** the child runs its container resources on `other` and the parent keeps its own platform

### Requirement: Request test bindings once

A Tinfra test run SHALL accept an inferred binding pattern by default unless the project explicitly disables inference. Explicit `needs` SHALL remain supported. Only the bindings requested directly SHALL be passed to the test; dependencies declared by resources or values SHALL be acquired transitively.

#### Scenario: An inferred test uses an alias

- **WHEN** a managed Tinfra test requests `{ sql: db }`
- **THEN** the callback receives the typed `sql` binding under the local name `db`

### Requirement: Request bindings on demand outside the managed runner

A standalone test SHALL be able to request a typed binding with `use(name)` or a typed tuple of bindings with `use(names)`, in input order. The test SHALL reuse shared resources across requests and close the scopes it owns on success and failure.

#### Scenario: Get a tuple with a shared dependency

- **WHEN** a standalone test calls `use(['checkout', 'sql'])` and both depend on PostgreSQL
- **THEN** it receives the typed checkout client and SQL connection in that order, using one PostgreSQL instance

#### Scenario: Request resources one at a time

- **WHEN** a standalone test requests `checkout` first and `sql` later
- **THEN** the SQL connection uses the PostgreSQL instance already acquired for Checkout

### Requirement: Start a resource afresh per test or suite

A binding of a resource that Tinfra starts SHALL accept `bind(..., { fresh })` with `'test'` or `'suite'`. Tinfra SHALL then start a new instance of the resource, with its own outputs, in every scope of that kind, and release it when the scope closes, even if a test failed. A resource that depends on a fresh binding SHALL start afresh in the same scope, as it does for an isolated binding. The shared session SHALL NOT start the resource unless a session-level binding needs it.

#### Scenario: Two tests, two servers

- **WHEN** two tests of a `fresh: 'test'` store write the same key
- **THEN** each reads its own value from a different instance with a different `url`, and both instances are released when their tests end

#### Scenario: A service depends on the fresh store

- **WHEN** an owned service references a `fresh: 'test'` binding in its environment
- **THEN** the service starts in each test against that test's instance

#### Scenario: A failed test

- **WHEN** a test fails
- **THEN** its instance is released as for a passing one

### Requirement: Refuse a fresh binding that would mislead or harm

Planning SHALL reject `fresh` on a borrowed resource, on a binding that is also `isolate`d or `keep`t, and a value of a longer-lived scope that needs a fresh binding, with the code `isolation_unsupported` or `scope_violation` as for `isolate`.

#### Scenario: A borrowed resource

- **WHEN** a binding is redefined with `external(...)` and is `fresh`
- **THEN** planning fails with `isolation_unsupported` and nothing is started

#### Scenario: Fresh and isolated together

- **WHEN** a binding sets both `fresh` and `isolate`
- **THEN** planning fails and says to choose one

### Requirement: Keep the typed client working on a fresh binding

A fresh binding that offers a client SHALL hand each scope a client of that scope's instance and dispose it before the instance is released.

#### Scenario: Store client per test

- **WHEN** a `fresh: 'test'` Redis binding is bound with `store: true`
- **THEN** `client` of each test talks to that test's server and is closed before its container is removed

### Requirement: Opt in to an OCI workspace HTTP resource

The Tinfra OCI workspace HTTP example SHALL declare an opt-in owned resource backed by Nestlet's TypeScript client. It SHALL run explicit argv in a configured OCI layout selected by ID and expose a typed HTTP URL. The example SHALL delegate host ownership, protocol and lease lifecycle to the library, without invoking the CLI or falling back to Docker or a local process. ADR 0012 session scopes and ADR 0013 Compose execution are unchanged.

#### Scenario: Reuse the same HTTP test with another provider

- **WHEN** a session binds the HTTP service to a valid Nestlet workspace instead of a local process
- **THEN** dependents and tests use the same URL binding and HTTP client contract without access to Nestlet handles

#### Scenario: Do not start infrastructure during planning

- **WHEN** Tinfra loads or plans a project but does not acquire the resource
- **THEN** no Nestlet process, socket or workspace is created

### Requirement: Wait for application readiness separately from the workspace

The example's provider SHALL use a managed client lease that renews during preparation, readiness and execution. It SHALL publish only the HTTP URL after a bounded probe on the loopback endpoint succeeds. A terminal workspace failure or lost observation SHALL fail the resource and invoke session cleanup.

#### Scenario: Guest acknowledges before the app listens

- **WHEN** Nestlet reports a running workspace before the HTTP readiness probe succeeds
- **THEN** the session keeps the lease live without making the URL available to dependents or test workers

#### Scenario: The ready workspace exits

- **WHEN** the service exits or its control status can no longer be established within the observation deadline
- **THEN** the provider fails the lease, the session releases owned resources, and no unknown exit is reported as a confirmed status

### Requirement: Preserve owned workspace cleanup on uncertain acquisition

The example's provider SHALL propagate cancellation into the Nestlet client, which releases the original workspace ID using a separate deadline if Start may have been accepted. Cleanup SHALL succeed only after confirmed release; an unresolved outcome SHALL stay visible alongside the triggering failure, without destroying the host underneath uncertain workspaces.

#### Scenario: Start acknowledgment is lost

- **WHEN** Start times out or is cancelled before Tinfra learns whether Nestlet accepted it
- **THEN** the client releases the original ID without a duplicate acquisition and Tinfra preserves any unconfirmed cleanup separately

#### Scenario: Parallel sessions are independent

- **WHEN** two sessions start the same image and stop only the first
- **THEN** the sessions use distinct owned workspace resources and loopback endpoints, and the second remains usable after the first releases its workspace

### Requirement: Compose builder steps in application order

A `Tinfra` description SHALL offer `pipe(fn)`, which calls `fn` exactly once, synchronously, with that same description and returns the value `fn` returns. `pipe` SHALL NOT change the description or copy it, and the type of each step SHALL be checked against the type returned by the previous one, so that a step cannot use a binding the earlier steps did not declare and the result exposes every binding the steps declared. The result type is not restricted to `Tinfra`.

#### Scenario: Chain helpers that add bindings

- **WHEN** `tinfra.pipe(withDb).pipe(withCache)` is built, where each helper binds one name
- **THEN** the result is the same project as `withCache(withDb(tinfra))` and starting `['db', 'cache']` acquires both

#### Scenario: A step needs a binding that is missing

- **WHEN** a helper typed for a stack with `db` is piped from a stack without `db`
- **THEN** compilation fails

#### Scenario: Function receives the same instance

- **WHEN** `t.pipe(fn)` is called
- **THEN** `fn` runs once with `t` itself, `t` is unchanged, and `pipe` returns what `fn` returned

#### Scenario: Function throws

- **WHEN** `fn` throws
- **THEN** `pipe` throws the same error and no description is produced

### Requirement: Fail a session when a binding that had to be used was not

`Tinfra.bind` SHALL accept `expect: { used, reason?, timeoutMs? }` for any resource kind; `used` receives the outputs of the resource and answers whether it was used. Tinfra SHALL evaluate it once per session, after the code that uses the session finishes and before the resource is released, only for a binding started in that session, and SHALL release every resource even when a check fails.

#### Scenario: The simulator was used

- **WHEN** a binding declares `expect.used` and it resolves to `true` after the tests
- **THEN** the session ends without error

#### Scenario: The simulator was not used

- **WHEN** every test passes but `expect.used` resolves to `false`
- **THEN** `tinfra test` exits with a non-zero code and the resource was released after the check

#### Scenario: The binding was not started

- **WHEN** a session starts only other bindings, for example because `inferNeeds` left this one out
- **THEN** `expect.used` is not called and the session does not fail

### Requirement: Report a failed expectation without hiding the cause

A `used` that returns `false` or rejects SHALL fail with a `TinfraError` coded `expectation_failed` whose message names the binding and includes `reason`; a rejection SHALL be its `cause`. Several failures SHALL be one `AggregateError`; `run`, `up` and tests without `needs` wrap even one in it. Tinfra SHALL NOT print the outputs of the resource. When the scope closes with `failed: true`, including when `tinfra test` fails, the checks SHALL NOT run.

#### Scenario: The message names the binding

- **WHEN** `expect.used` resolves to `false` with `reason: 'the Core never reached the simulator'`
- **THEN** the error says that binding "was expected to be used during the session" followed by the reason

#### Scenario: The check cannot be made

- **WHEN** `expect.used` throws
- **THEN** the session fails with `expectation_failed` and the thrown error is its cause

#### Scenario: A probe never settles

- **WHEN** `expect.used` has not settled after its deadline, 30 seconds unless `expect.timeoutMs` says otherwise
- **THEN** the session fails with `expectation_failed`, its cause says the check did not settle within that deadline in milliseconds, and the resources are still released

#### Scenario: A slower deadline

- **WHEN** `expect.timeoutMs` is `60000` and `expect.used` answers after 40 seconds
- **THEN** the answer counts and the session ends as it would for any other answer

#### Scenario: A test already failed

- **WHEN** a test fails and a binding with `expect` was not used
- **THEN** only the test failure is reported and `expect.used` is not called

### Requirement: Validate the deadline of a check before starting

`expect.timeoutMs`, when present, SHALL be a positive integer number of milliseconds no larger than 2147483647 (the longest delay a Node timer supports). Planning the session SHALL fail with a `TinfraError` coded `invalid_binding` that names the binding when it is not, before any resource is started.

#### Scenario: An invalid deadline

- **WHEN** `expect.timeoutMs` is `0`, negative, fractional, `NaN` or infinite
- **THEN** starting the session fails with `invalid_binding` naming the binding, and nothing was started

### Requirement: Check expectations where the resources are released

The check SHALL run once at the end of `tinfra test`, whatever the runner, and when a `start()` scope is disposed, a `session()` scope closes or an on-demand test scope closes. A process that attaches to outputs acquired by a host SHALL NOT run it. A binding that changes per suite or per test (`isolate`, `fresh` or a dependency on one) SHALL NOT declare `expect`: starting it SHALL fail with `isolation_unsupported`.

#### Scenario: Per-scope binding

- **WHEN** `expect` is set on a binding with `fresh: 'test'`
- **THEN** starting it fails with `isolation_unsupported`

#### Scenario: A worker attaches to a host

- **WHEN** test workers attach to the outputs of a host with `session(names, { outputs })`
- **THEN** they never call `expect.used`; only the host calls it, once, when it closes

#### Scenario: A standalone `use()`

- **WHEN** a test outside `tinfra test` requests a binding with `use()` and its scope closes
- **THEN** the check runs once at that point for the bindings the test requested and not for the others

#### Scenario: Programmatic session

- **WHEN** a scope from `start()` is disposed and its binding was not used
- **THEN** the disposal fails with `expectation_failed`

### Requirement: Integrate Bun's test runner

The environment SHALL offer `bunTest` from `tinfra/bun-test`, a `Runner` over `bun:test` that implements the same runner port as `vitest` and `nodeTest` with no change to the port. Its per-test options SHALL be Bun's own (`timeout`, `retry`, `repeats`), passed next to `needs`. Each test process SHALL read the session outputs from `TINFRA_OUTPUTS`, as `nodeTest` does, and every test file SHALL open its own suite scope.

#### Scenario: Declare tests with Bun

- **WHEN** a test file calls `t.test(bunTest)` and runs under `tinfra test --runner=bun:test`
- **THEN** each test receives the bindings listed in its `needs`, and the file's scopes close after its last test

#### Scenario: Run a Bun test file directly

- **WHEN** a file whose `bunTest` tests declare `needs` runs with plain `bun test`, outside `tinfra test`
- **THEN** those tests fail because the managed session outputs are unavailable

### Requirement: Run a project outside a test runner

`Tinfra.run({ needs }, fn)` SHALL acquire `needs` and what they need, call `fn` with the typed `use` that tests without `needs` receive, return what `fn` returns and release everything afterwards, whether `fn` returned, threw or was aborted by `signal`, SIGINT or SIGTERM. Bindings outside `needs` SHALL be acquired only when `use` asks for them.

#### Scenario: The callback returns

- **WHEN** `run({ needs: ['api'] }, fn)` is called and `fn` returns a value
- **THEN** only `api` and its dependencies were acquired, the value is returned and they are released

#### Scenario: The callback throws

- **WHEN** `fn` throws and everything acquired is released without errors
- **THEN** the same error is thrown

### Requirement: Keep a stack alive until stopped

`Tinfra.up({ needs })` SHALL acquire like `run` and return `use`, `stop()` and `[Symbol.asyncDispose]`. `stop()` SHALL release everything once; repeated calls SHALL return the same result. SIGINT or SIGTERM SHALL stop the stack and then end the process as the signal would have.

#### Scenario: Stopped twice

- **WHEN** `stop()` is called twice, or after `await using` disposed the handle
- **THEN** resources are released once and nothing fails

### Requirement: Give each test a signal

The callback of a test SHALL receive a second argument, separate from its bindings, whose `signal` is an `AbortSignal`. It SHALL be the signal that the runner gives to that test. With `bun:test`, which gives none, it SHALL abort when the `timeout` option of that test passes. In any other case it SHALL never abort.

#### Scenario: The runner stops the test

- **WHEN** a test of Vitest or `node:test` exceeds its timeout
- **THEN** its `signal` aborts, and what received it can stop

#### Scenario: A binding with the same name

- **WHEN** a project has a binding called `signal`
- **THEN** the first argument has the binding and the second one has the signal of the test

#### Scenario: A runner without signals

- **WHEN** a runner adapter calls the body without a context
- **THEN** the test still gets a `signal`, which does not abort

### Requirement: Keep the original error when cleanup also fails

When a test body or a `run` callback fails or is interrupted, or an interrupt stops a stack that is opening, and cleanup also fails, Tinfra SHALL throw an `AggregateError` with the message `Execution and cleanup failed`, whose errors are the original one and then the cleanup one, and whose cause is the original one. A single failure SHALL be thrown unchanged. When a resource fails to start, a failure releasing those acquired with it SHALL NOT replace that error.

#### Scenario: Body and cleanup both fail

- **WHEN** a test body or `run` callback fails and releasing its resources fails too
- **THEN** the thrown `AggregateError` holds the body error first, as its cause as well, and the cleanup error second

#### Scenario: A resource requested by the callback fails to start

- **WHEN** a `run` callback asks for a resource that fails to start, and releasing one acquired earlier fails too
- **THEN** the thrown `AggregateError` holds the start error first, as its cause as well, and the cleanup error second

#### Scenario: Only the cleanup fails

- **WHEN** the body succeeds and releasing its resources fails
- **THEN** the cleanup error is thrown as it is, not wrapped in `Execution and cleanup failed`
