# Proposed 1.0 delta: environment ownership ([D02–D04, D06, D09–D13](../../plan.md), ADRs 0010, 0012)

## MODIFIED Requirements

### Requirement: Compose and select bindings

An environment SHALL compose unique bindings immutably. Plugins, groups, typed steps, resources, local values and overrides SHALL leave the parent unchanged. `ref(handle, output)` SHALL be symbolic and typed. Selection SHALL acquire transitive prerequisites but expose only requested bindings. A derived environment SHALL reflect its actual capabilities, not blindly retain its parent's type.

#### Scenario: Start a dependent binding

- **WHEN** `api` refers to `ref(db, 'url')` but the caller requests only `api`
- **THEN** the selected database is acquired first, the reference resolves for this instance, and the caller sees `api` rather than the dependency closure

#### Scenario: Request an unknown binding

- **WHEN** a caller requests an unknown binding or output
- **THEN** a statically identifiable error is rejected by TypeScript and a dynamic invalid request fails before it starts resources

#### Scenario: Plan an invalid dependency graph

- **WHEN** references or explicit ordering edges contain a cycle or an unknown target
- **THEN** planning rejects the invalid graph before acquisition without dropping an edge to make the plan work

#### Scenario: Derive a project with an external endpoint

- **WHEN** `with` replaces an owned service with a compatible external URL
- **THEN** dependents resolve the replacement, the child does not own it, and the parent retains its original definition and client
- **AND** if the override removes a required output or isolation capability, typing where possible and otherwise planning reject it before starting anything

#### Scenario: Add a client family

- **WHEN** an extension supplies a client factory compatible with a resource's outputs
- **THEN** `bind` infers the resulting `client` without a vendor-specific option, protocol branch or new overload; an incompatible endpoint is rejected

#### Scenario: Acquire a resource with a local controller

- **WHEN** a provider offers a typed local view and a test requests that binding without specifying `fresh`
- **THEN** the process running the test owns one view for that test, repeated requests return the same view and another test receives its own
- **AND** symbolic references and interprocess outputs carry only the declared string values, never the controller

#### Scenario: Do not treat an untrusted controller as a promise

- **WHEN** a provider declares a local resource but its lease has no view, a primitive view or a view with a callable `then`
- **THEN** readiness fails before publication and the owner releases the lease without calling `then` or starting dependents
- **AND** a string output or an ordinary data property named `then` remains valid

#### Scenario: An override keeps the options of its binding

- **WHEN** `with` redefines a resource bound with `client`, `clients`, `isolate`, `fresh` or `keep`
- **THEN** the child keeps those options, checks them again against the new resource and fails when it cannot satisfy one

### Requirement: Release resources on completion and failure

The session SHALL register owned leases before readiness, release in dependency-safe reverse order and preserve cleanup failures. Failed acquisition SHALL unwind partial work, never expose an unready endpoint or invalidate another live lease. Users of a shared node SHALL receive its one failure, with no silent retry. Only a new explicit script request MAY reacquire it, after confirmed rollback with no remaining effects.

#### Scenario: A later resource fails

- **WHEN** a resource fails after acquiring dependencies used only by the failed acquisition
- **THEN** its partial leases and those exclusive dependencies are released without hiding the original error

#### Scenario: Two callers await the same failure

- **WHEN** two workers request the same new node and its readiness fails
- **THEN** both receive failure, the partial node is cleaned once, and no new acquisition races its cleanup or receives its stale result
- **AND** if the session must end, it reports that failure to affected callers before unwinding their leases; a still-running branch never silently loses its dependencies

#### Scenario: Request a failed node again

- **WHEN** a script calls `get` again after a failure whose rollback is confirmed and left no effects
- **THEN** one new acquisition starts; if release or effects are uncertain, the request is refused. A managed run or a native test retry keeps the recorded failure

#### Scenario: A cached resource dies after readiness

- **WHEN** a live lease reports terminal failure
- **THEN** the session is failed and cleaned up and no later request receives the dead endpoint as ready

#### Scenario: A resource created for one test dies

- **WHEN** a resource created for one test dies while its clients open or while the test runs
- **THEN** only that test fails, at once, and receives the death once; the other tests keep running

### Requirement: Keep the original error when cleanup also fails

When the body of `project.test` or `project.run` fails or is interrupted, or an interrupt stops a session that is opening, and releases also fail, Tinfra SHALL throw an `AggregateError` with the message `Execution and cleanup failed`. Its `cause` and first error are the original value; the release failures follow. A single failure SHALL be thrown unchanged. When a resource fails to start, a failure releasing those acquired with it SHALL NOT replace that error.

#### Scenario: Body and cleanup both fail

- **WHEN** the callback of `project.test` or `project.run` throws any value, even a falsy one, and a release fails too
- **THEN** the thrown `AggregateError` holds the original value first, as its cause as well, and each release failure after it

#### Scenario: A resource requested by the callback fails to start

- **WHEN** a callback asks with `get` for a resource that fails to start, and releasing one acquired earlier fails too
- **THEN** the thrown `AggregateError` holds the start error first, as its cause as well, and the cleanup error second

#### Scenario: A test asks again for what failed

- **WHEN** `get` in a test fails because a fresh binding, or one it depends on, does not start or is not released, and the test asks for either again
- **THEN** it fails the same way with no second start, and bindings that did not fail stay available

#### Scenario: Only a client fails in a test

- **WHEN** `get` in a test starts several fresh bindings and the client of one fails
- **THEN** the others keep their running instance and client, and nothing starts twice

#### Scenario: Only the cleanup fails

- **WHEN** the body succeeds and releasing its resources fails
- **THEN** the cleanup error is thrown as it is, not wrapped in `Execution and cleanup failed`

### Requirement: Scope values

The environment SHALL build each JavaScript value once per declared local scope from exactly its declared `needs`, not from parsing the factory. It SHALL release values innermost first and reject dependencies on shorter-lived bindings, including transitive ones. An explicit `dispose(value)` SHALL take precedence over the value's own async or synchronous disposal.

#### Scenario: Reuse a suite value

- **WHEN** multiple tests in one file request the same suite value
- **THEN** they receive the same instance and a different suite constructs its own

#### Scenario: Reject invalid scope dependency

- **WHEN** a suite value depends on a service tied to a per-test database
- **THEN** planning rejects the lifetime violation, even if the database is only an indirect dependency

#### Scenario: Clean a value up with dispose

- **WHEN** the scope of a value with `dispose` ends, including after a failed test
- **THEN** `dispose` runs exactly once and its own disposal method is not called

#### Scenario: Redefine a value in a child

- **WHEN** a child replaces a value factory
- **THEN** the parent's disposal callback is not applied to the new value

#### Scenario: Restrict the factory parameter

- **WHEN** the project declares `db` and `cache` but a value lists only `db` in `needs`
- **THEN** the factory can use `db` but cannot type-check an access to `cache`, and the runtime does not inject it

### Requirement: Integrate test runners

`project.test(runner)` SHALL offer the same selection and lifecycle on Vitest, `node:test` and `bun:test`, with no option naming the owner. The runner SHALL keep discovery, filtering, retries, timeouts and reporting. Without any trace of a managed launch, each test file SHALL own what it acquires. With any trace, a test SHALL take shared resources from that host or fail before acquiring anything.

#### Scenario: Run an example directly with Vitest

- **WHEN** a file using `project.test(vitest)` is run with `vitest` itself, with neither a launch mark nor a host connection
- **THEN** the file acquires what its tests select and releases it at its end, and two files own separate copies

#### Scenario: A managed launch loses its host

- **WHEN** a launch mark arrives without a connection, a connection arrives without a mark, or the connection is expired, incompatible, from another run or no longer answers
- **THEN** the test fails before any acquisition and names what is missing; it never falls back to local ownership

#### Scenario: Keep one logical scope per attempt

- **WHEN** a runner retries a test that uses a suite value, a test value and an isolated resource
- **THEN** each attempt gets a separate test scope and signal, the suite value is reused, and all failed attempts clean up their own resources

### Requirement: Bound concurrent resource acquisition

The runtime SHALL plan dependencies before acquisition, coalesce requests by resource identity within the owning scope and acquire independent ready nodes concurrently within the configured positive bound. It SHALL keep one logical session identity as that session grows. Terminal lease failure SHALL invalidate the session and initiate cleanup.

#### Scenario: Invalid concurrency

- **WHEN** the configured concurrency is not a positive integer
- **THEN** the runtime rejects it before acquiring resources

#### Scenario: Overlapping dependency closures

- **WHEN** two workers simultaneously request different services sharing the same session database
- **THEN** the database starts once, each service waits for its readiness, and subsequent requests reuse it until the run ends

#### Scenario: Independent branches overlap

- **WHEN** two independent acquisitions each wait for the other to start and the concurrency bound is at least two
- **THEN** both can enter acquisition without either finishing first, including across simultaneous requests

#### Scenario: Extend the environment in stages

- **WHEN** requests made at different times touch the same Compose project or workspace runtime
- **THEN** they share the same session identity, stack or connection and lifetime, not a new session per extension

### Requirement: Bound readiness per binding

A binding's `startupTimeoutMs` SHALL bound its acquisition through readiness and required preparation. A probe's `ready.timeoutMs` SHALL bound only its own wait. The earlier active deadline wins; a probe cannot extend startup. On expiry Tinfra SHALL report `timeout` with the binding and stage and unwind owned work under a separate cleanup bound.

#### Scenario: A slow resource gets a longer deadline

- **WHEN** a caller increases the probe timeout for a slow database and grants sufficient startup time
- **THEN** the database can become ready after the old probe default, without extending the configured startup deadline

#### Scenario: A resource misses its deadline

- **WHEN** building, starting or preparing a resource exhausts its startup budget
- **THEN** no dependent starts, any pending probe is cancelled and partial acquisitions are released even though the startup signal has expired

#### Scenario: The probe expires first

- **WHEN** a probe has 2000 ms and 10000 ms remain in the binding budget
- **THEN** the deadline of the probe is not silently replaced by the longer binding budget

### Requirement: Open nested scopes for a test run

`project.runtime.host` and `project.runtime.session` SHALL retain manual session, suite and test scope control, including opening a test directly under a session. A child SHALL NOT create a private substitute for a missing shared resource. Closing a parent SHALL close its open children first and release only what it owns, idempotently.

#### Scenario: Share resources across files and tests

- **WHEN** two files each open a suite and several tests against one session
- **THEN** shared infrastructure is acquired once, session values are local to the execution process or registry, suite values once per file and test values once per test

#### Scenario: Request a binding the session did not open

- **WHEN** a child needs a shared prerequisite not yet opened
- **THEN** an incremental request goes through the owning session if permitted, and a request outside an explicit restriction fails instead of provisioning independently

### Requirement: Request test bindings once

A test SHALL default to inference from the original callback's first parameter. Literal `needs` SHALL take precedence and bypass inspection. Only direct selections SHALL appear in the first argument. The second argument SHALL expose `get` and `signal` independently of binding names. Runner options alone SHALL NOT disable inference.

#### Scenario: An inferred test uses an alias

- **WHEN** the callback is `async ({ sql: db, api }, { signal }) => ...` with only a runner timeout option
- **THEN** it receives `sql` under the local alias `db`, `api` and the test signal; no binding named `db` is requested on account of the alias

#### Scenario: Register an imported callback or no parameters

- **WHEN** an imported function has a readable static destructuring pattern or a callback has no parameters
- **THEN** the former selects its literal keys and the latter selects nothing; neither callback is executed to discover dependencies

#### Scenario: Do not guess dynamic selection

- **WHEN** the original parameter is an opaque identifier, contains rest or computed keys, or the compiled function has no reliably readable signature
- **THEN** Tinfra asks for explicit `needs` without provisioning all bindings, and the same callback works with a valid explicit selection even if its source cannot be inspected

#### Scenario: Resolve an optional dependency at runtime

- **WHEN** `get('billing')` executes only on one branch of a test that already selected `api`
- **THEN** the other branch incurs no billing work, and the first reuses the active session, private copies and clients rather than opening a separate stack

### Requirement: Request bindings on demand outside the managed runner

The proposed standalone path SHALL resolve typed `get(name)` and `get(names)` against a single incrementally acquired environment. A tuple SHALL retain input order. The owner SHALL close the scopes on success, failure and cancellation; no extra worker host is required for a script.

#### Scenario: Get a tuple with a shared dependency

- **WHEN** a caller requests `['checkout', 'sql']` on the same handle
- **THEN** the result is a checkout client binding and the SQL value in that order, sharing their database

#### Scenario: Request resources one at a time

- **WHEN** the caller first acquires Checkout, then requests SQL, then Checkout again
- **THEN** the same Checkout and database are reused, and shutdown releases each owned resource once

### Requirement: Keep the typed client working on a fresh binding

Each fresh scope SHALL bind its primary and named clients to that instance's endpoints, dispose them before releasing the instance and keep them isolated from clients of other scopes.

#### Scenario: Store client per test

- **WHEN** two tests use a fresh Redis resource with a client
- **THEN** each client talks to its own server and is closed before its container is removed

#### Scenario: Partial client initialization

- **WHEN** one named client fails after another client was created for the same attempt
- **THEN** the created local client is released without closing another test's session-owned transport or masking the initialization error

### Requirement: Run a project outside a test runner

`Tinfra.run({ needs }, fn)` SHALL acquire `needs` and what they need, call `fn` with the selected values and a context with `get` and `signal`, return what `fn` returns and release everything afterwards, whether `fn` returned, threw or was aborted by `signal`, SIGINT or SIGTERM. Bindings outside `needs` SHALL be acquired only when `get` asks for them.

#### Scenario: The callback returns

- **WHEN** `run({ needs: ['api'] }, fn)` is called and `fn` returns a value
- **THEN** only `api` and its dependencies were acquired, the value is returned and they are released

#### Scenario: The callback throws

- **WHEN** `fn` throws and everything acquired is released without errors
- **THEN** the same error is thrown

### Requirement: Report a failed expectation without hiding the cause

A `used` that returns `false` or rejects SHALL fail with a `TinfraError` coded `expectation_failed` whose message names the binding and includes `reason`; a rejection SHALL be its `cause`. Several failures SHALL be one `AggregateError`; `run`, `start` and tests without an explicit `needs` wrap even one in it. Tinfra SHALL NOT print the outputs of the resource. When the scope closes with `failed: true`, including when `tinfra test` fails, the checks SHALL NOT run.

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

### Requirement: Check expectations where the resources are released

The check SHALL run once per owner, before it releases: the host of `tinfra test`, after its workers end; a `run`, `start` or `project.runtime.session` owner; a directly run file, after its last test. It SHALL cover every binding that owner started, dependencies included, except one that was only preloaded. A worker SHALL NOT run it. A binding that changes per suite or per test (`isolate`, `fresh` or a dependency on one) SHALL NOT declare `expect`: starting it fails with `isolation_unsupported`.

#### Scenario: Per-scope binding

- **WHEN** `expect` is set on a binding with `fresh: 'test'`
- **THEN** starting it fails with `isolation_unsupported`

#### Scenario: A worker attaches to a host

- **WHEN** test workers take shared resources from a host through the runner port
- **THEN** they never call `expect.used`; only the host calls it, once, when it closes

#### Scenario: A standalone `use()`

- **WHEN** a file run outside `tinfra test` has two tests that need `api`, and only the second makes it call the simulator that it depends on
- **THEN** the check runs once, when the file releases, and passes; if a test of the file failed, it does not run

#### Scenario: An unused dependency

- **WHEN** every test needs only `api`, which depends on a simulator with `expect` that nothing calls
- **THEN** the owner fails with `expectation_failed` and names the simulator

#### Scenario: Programmatic session

- **WHEN** a scope from `start()` is disposed and its binding was not used
- **THEN** the disposal fails with `expectation_failed`

### Requirement: Fail a session when a binding that had to be used was not

`Tinfra.bind` SHALL accept `expect: { used, reason?, timeoutMs? }` for any resource kind; `used` receives the outputs of the resource and answers whether it was used. Tinfra SHALL evaluate it once per session, after the code that uses the session finishes and before the resource is released, only for a binding started in that session, and SHALL release every resource even when a check fails.

#### Scenario: The simulator was used

- **WHEN** a binding declares `expect.used` and it resolves to `true` after the tests
- **THEN** the session ends without error

#### Scenario: The simulator was not used

- **WHEN** every test passes but `expect.used` resolves to `false`
- **THEN** `tinfra test` exits with a non-zero code and the resource was released after the check

#### Scenario: The binding was not started

- **WHEN** a session starts only other bindings, for example because no test needed this one
- **THEN** `expect.used` is not called and the session does not fail

### Requirement: Integrate Bun's test runner

The environment SHALL offer `bunTest` from `tinfra/bun-test`, a `Runner` over `bun:test` that implements the same runner port as `vitest` and `nodeTest`. Its per-test options SHALL be Bun's own (`timeout`, `retry`, `repeats`), passed next to `needs`. Under `tinfra test` each test process SHALL take shared resources from the host through that port, as `nodeTest` does, and every test file SHALL open its own suite scope.

#### Scenario: Declare tests with Bun

- **WHEN** a test file calls `t.test(bunTest)` and runs under `tinfra test --runner=bun:test`
- **THEN** each test receives the bindings listed in its `needs`, and the file's scopes close after its last test

#### Scenario: Run a Bun test file directly

- **WHEN** a file whose `bunTest` tests declare `needs` runs with plain `bun test`, outside `tinfra test`
- **THEN** the file owns what it opens, as `Integrate test runners` defines, and releases it at its end

### Requirement: Validate the deadline of a check before starting

`expect.timeoutMs`, when present, SHALL be a positive integer number of milliseconds no larger than 2147483647 (the longest delay a Node timer supports). Planning an acquisition SHALL fail with a `TinfraError` coded `invalid_binding` that names the binding when it is not, before any resource of that acquisition is started.

#### Scenario: An invalid deadline

- **WHEN** `expect.timeoutMs` is `0`, negative, fractional, `NaN` or infinite
- **THEN** the first request that needs the binding fails with `invalid_binding` naming it, and that request started nothing

### Requirement: Report failures with stable codes

Every error class that Tinfra exports SHALL extend `TinfraError` and carry a stable snake_case `code`, a human-readable message and, when there is one, the original error as `cause`. A class with data of its own SHALL keep it in typed properties. A wrong argument MAY fail with a plain `TypeError` or `RangeError`. Errors thrown by user code, a runner or a library SHALL reach the caller unchanged unless a requirement says that Tinfra wraps them.

#### Scenario: Codes of the environment

- **WHEN** composing, planning or starting an environment fails
- **THEN** the `code` is one of `resource_failed`, `dependency_cycle`, `timeout`, `unknown_binding`, `name_taken`, `scope_violation`, `invalid_binding`, `capability_registered`, `missing_resource`, `missing_schema`, `migration_failed`, `missing_output`, `missing_binary` or another documented one

#### Scenario: Codes of the other classes

- **WHEN** a protocol, database or import error is thrown
- **THEN** its `code` is `http_status`, `http_validation`, `http_parse`, `grpc_status`, `constraint_violation`, `invalid_compose`, `invalid_contract` or `invalid_descriptor`; `SourceError`, `ProjectError` and `ComponentError` have several each

#### Scenario: Branch on the failure kind

- **WHEN** a caller starts a binding that does not exist, or two bindings reference each other
- **THEN** the rejection is a `TinfraError` whose `code` is `unknown_binding` or `dependency_cycle` respectively

#### Scenario: Keep the original cause

- **WHEN** a resource fails while it is acquired
- **THEN** the `TinfraError` has code `resource_failed` and carries the original error as `cause`

#### Scenario: A declared executable is missing

- **WHEN** an acquisition would start a service whose `requires` names an executable that is not on its `PATH`
- **THEN** the rejection is a `TinfraError` with code `missing_binary` and that acquisition has started nothing; resources of earlier acquisitions may be running

### Requirement: Refuse a fresh binding that would mislead or harm

Planning SHALL reject `fresh` on a borrowed resource, on a binding that is also `isolate`d or `keep`t, and a value of a longer-lived scope that needs a fresh binding, with the code `isolation_unsupported` or `scope_violation` as for `isolate`.

#### Scenario: A borrowed resource

- **WHEN** a binding is redefined with `external(...)` and is `fresh`
- **THEN** planning fails with `isolation_unsupported` and that request starts nothing

#### Scenario: Fresh and isolated together

- **WHEN** a binding sets both `fresh` and `isolate`
- **THEN** planning fails and says to choose one

## ADDED Requirements

### Requirement: Recognize a Tinfra error without its class identity

`TinfraError.is(value)` SHALL return whether `value` is an error of the Tinfra family, and the same method on a subclass SHALL do so for that class, narrowing the type in both cases. It SHALL work for an error created by another installed copy of Tinfra, SHALL NOT rely on `instanceof`, and SHALL return `false`, without throwing, for any other thrown value.

#### Scenario: Two installed copies

- **WHEN** one copy of Tinfra throws an `HttpStatusError` and another copy asks `TinfraError.is(error)` and `HttpStatusError.is(error)`
- **THEN** both return `true`, while `ResourceError.is(error)` returns `false`

#### Scenario: Something else was thrown

- **WHEN** the value is `undefined`, a string, a plain `Error`, an object with a `code`, or a proxy that throws when read
- **THEN** `TinfraError.is` returns `false`

### Requirement: Report several problems as issues

An error that collects several problems SHALL expose them as `issues`, each with a `message` and, when known, a `path`, in the shape of a Standard Schema issue. An error with a single cause SHALL NOT have `issues`. An issue that Tinfra writes SHALL NOT quote the rejected value; the message of a user's schema is kept as it is.

#### Scenario: A response with two wrong fields

- **WHEN** a response breaks its schema in `id` and in `lines[0].price`
- **THEN** the `HttpValidationError` has code `http_validation` and two `issues` whose `path` names each field

#### Scenario: A Compose file with two problems

- **WHEN** a Compose file declares two unsupported keys
- **THEN** the `ComposeError` has code `invalid_compose` and one issue for each, whose `path` starts with the service

### Requirement: Name composition by what it adds

`use(plugin)` SHALL add plugins, `include(importer)` SHALL add imported resources and `include(prefix, project)` SHALL compose a project under a prefix. Collisions SHALL be rejected, never renamed. Local values SHALL keep `value(name, factory, options)` so the factory type reaches its options.

#### Scenario: Give a project its own cleanup deadline

- **WHEN** a caller derives a project with `tinfra.configure({ cleanupTimeoutMs: 90_000 })` and adds bindings to it
- **THEN** the derived project shares 90,000 ms across its cleanup, while a second project built directly from `tinfra` keeps the default; neither declaration starts any resources

#### Scenario: Import a Compose file

- **WHEN** a project calls `include(compose(files))` and `include('billing', child)`
- **THEN** imported resources join the graph and the child's join under `billing`; a duplicate name is rejected

#### Scenario: Infer the disposed value

- **WHEN** `value('pool', createPool, { dispose })` uses a sync or async factory
- **THEN** `dispose` receives the pool type without an annotation

### Requirement: Select typed endpoints without guessing a protocol

Named endpoints SHALL retain literal names and declared protocol capabilities from resource declaration through `ref`, overrides and client binding. The client factory selects a compatible endpoint explicitly or defaults to a compatible `url`, never the first available endpoint. Static incompatibilities SHALL be type errors and dynamic ones SHALL fail planning before acquisition. A URL scheme alone does not establish a protocol.

#### Scenario: Select one of several endpoints

- **WHEN** `url` and `admin` offer HTTP and `inventory` offers gRPC, and a user selects a target for an HTTP factory
- **THEN** TypeScript suggests `url` and `admin`, not `inventory`; the gRPC factory suggests `inventory`, and both reject unknown names

#### Scenario: Change a resource or extract a factory

- **WHEN** a client selector is declared outside `bind` or a child replaces an endpoint with another protocol
- **THEN** the same compatibility checks apply; a missing or incompatible default `url` is not replaced by a guess, and TLS and socket requirements remain explicit

#### Scenario: Replace an explicitly typed process endpoint

- **GIVEN** a service declares `endpoints: { url: { protocol: 'http' } }` separately from `listen` and a client requires HTTP
- **WHEN** a child replaces it with `external({ url }, { endpoints: { url: { protocol: 'http' } } })`
- **THEN** the client uses the replacement without starting, probing or stopping it
- **AND** an incompatible or absent protocol declaration on the replacement fails before acquisition, even if the string starts with `http://`

#### Scenario: Use a raw external value

- **WHEN** a borrowed output is a string without endpoint metadata
- **THEN** the string remains usable as data without pretending to prove a protocol or auto-probing the target; a typed association needs explicit compatible information and runtime validation where necessary

### Requirement: Attach multiple clients without changing existing tests

`bind` SHALL support an optional primary `client` and optional additional `clients` keyed by alias. Each factory SHALL infer its own operations and return type independently of endpoint name. Adding an alias SHALL NOT change the primary shape or create a primary from the first alias. Client objects remain local and are not referenceable serializable outputs.

#### Scenario: Two clients share one HTTP endpoint

- **WHEN** two contracts use `url` and another client uses `inventory`
- **THEN** the original `api.client` works unchanged, `api.clients` exposes only the declared aliases and each client retains its contract, credential isolation and cancellation

#### Scenario: Reject collisions

- **WHEN** a definition uses reserved output `client` or `clients`, or composition registers an alias twice
- **THEN** reject the collision instead of overwriting an output or client; an alias and an endpoint both called `admin` are valid because they are in separate namespaces

### Requirement: Preserve resource and lifetime capabilities in TypeScript

Typed declarations SHALL reject incompatible lifecycle policies before execution where the facts are static. Runtime planning SHALL enforce the same restrictions for JavaScript, imports and overrides. A `fresh` instance, an isolated database copy, retention for debugging and durable storage are different commitments.

#### Scenario: Disallow impossible combinations

- **WHEN** a binding requests `fresh` and `isolate` together, `keep` without isolation, isolation without a supported driver, or a fresh or isolated borrowed resource
- **THEN** TypeScript rejects the literal combination and dynamic planning rejects it before mutating any target

#### Scenario: Bind existing infrastructure

- **WHEN** a project uses `external({ url })` or substitutes a compatible borrowed endpoint
- **THEN** Tinfra exposes only the supplied outputs and explicitly compatible clients; it does not implicitly probe, migrate, reset, stop or remove the borrowed resource

### Requirement: Compose bounded readiness conditions

The resource owner SHALL support simple readiness conditions and nonempty `all` or `any` groups under a shared `timeoutMs`. `all` requires every condition, with state checks still satisfied at the final evaluation. `any` requires one actual success. An invalid or unsupported condition SHALL fail before waiting, even inside `any`. Stop outstanding probes on success, terminal failure, timeout or cancellation.

#### Scenario: A log arrives before a dependency is usable

- **WHEN** a current-start `log` condition has matched but the HTTP probe still fails in `all`
- **THEN** neither the resource nor a dependent becomes usable; a previous instance's log cannot satisfy the new instance's condition

#### Scenario: A weak earlier success is not enough

- **WHEN** a TCP listener closes again before an independent health check passes
- **THEN** the two non-overlapping successes cannot satisfy `all`; a log match is an event for this start, not a continuous liveness check

#### Scenario: Either equivalent endpoint is sufficient

- **WHEN** one HTTP path initially refuses connections but the other succeeds within `any`'s deadline
- **THEN** readiness succeeds and cancels the other probe, without summing branch deadlines or leaving timers or log readers behind

#### Scenario: User-defined readiness

- **WHEN** a bounded `probe(outputs, { signal })` resolves false or the resource exits during startup
- **THEN** false permits another observation within the original deadline, but an exit terminates the wait; successful startup does not install an implicit continuous monitor

### Requirement: Use milliseconds for public durations

Public Tinfra duration inputs and outputs SHALL use milliseconds with explicit `Ms` names for duration fields. Preserve absolute timestamps, protocol status values and non-time sentinels. Validate finite whole values and each field's bounds before side effects. Tinfra SHALL specify precision and rounding centrally; each adapter converts once at its external boundary, not in user code.

#### Scenario: Read elapsed time

- **WHEN** a check takes 1500 ms
- **THEN** its structured report exposes `durationMs: 1500`, not seconds or a rounded display string, and a gRPC absolute deadline is not reinterpreted as a duration

#### Scenario: Use an invalid duration

- **WHEN** a caller passes a negative, fractional, non-finite or out-of-range duration
- **THEN** it fails before acquisition or dispatch rather than wrapping a platform timer or silently choosing an infinite wait

### Requirement: Choose the owner of the environment

`project.run` SHALL bracket its callback and return its result. `project.start` SHALL offer one handle with selected `values`, incremental `get`, idempotent `close()` and `Symbol.asyncDispose`, which SHALL NOT release a second time. Both SHALL honor cancellation and an empty initial selection, with the acquisition rules of managed tests.

#### Scenario: Run a bounded script

- **WHEN** `project.run({ needs: ['api'] }, fn)` finishes startup and `fn` returns, throws or is aborted
- **THEN** `fn` receives the selected values and execution context, the scope closes and the value or failure is preserved alongside any cleanup errors

#### Scenario: Startup fails before the callback

- **WHEN** a required service fails readiness before `project.run` can invoke `fn`
- **THEN** `fn` is not called, partial owned leases are released and any cleanup failures accompany the acquisition error

#### Scenario: Avoid collisions and duplicate release

- **WHEN** a project has bindings called `get` and `close` and a user closes the handle manually and via `await using`
- **THEN** `env.values.get` and `env.values.close` remain bindings, neither shadows a handle operation, and resources are released only once

#### Scenario: A signal ends the process while a handle is open

- **WHEN** the process receives SIGINT or SIGTERM while a `project.start` handle is open
- **THEN** what the handle opened is released and the process then ends as the signal would have

### Requirement: Deliver each release failure once

`await using` SHALL suffice; `close()` SHALL stay optional and idempotent. Scope exit SHALL throw a release failure only if no `close()` call already delivered it. If the body fails too, `Keep the original error when cleanup also fails` applies. Release SHALL have one deadline, with a Tinfra default that the project MAY change; exceeding it SHALL fail the test or run.

#### Scenario: Cleanup and process stop defaults

- **WHEN** a project with no configured cleanup deadline releases several resources, including a process
- **THEN** they share a deadline of 60,000 ms from the start of cleanup, not a new minute per resource; the process gets up to 10,000 ms to exit normally, subject to that deadline

#### Scenario: Handle a failed close

- **WHEN** `await env.close()` rejects, the caller catches it and the `await using` block ends
- **THEN** the exit neither releases again nor repeats that failure; without the manual call, the exit throws it

#### Scenario: A handwritten block and its release both fail

- **WHEN** the body of a handwritten `await using` block throws and the release at its end fails too
- **THEN** JavaScript throws `SuppressedError` with both, and the runner decides how to print it

#### Scenario: A release never finishes

- **WHEN** a release is still pending at its deadline, even if nothing else keeps the process alive
- **THEN** the test or run fails and names the unconfirmed resources; it is never reported as passed

### Requirement: Bind managed calls to a test attempt

The proposed HTTP and gRPC managed clients SHALL inherit cancellation from the owning test attempt without requiring an option per call. An explicit signal SHALL add cancellation rather than replace the inherited one. Mutable attempt state SHALL NOT be stored on the shared transport. The local client and outstanding calls SHALL end before their service, with a separate release deadline.

#### Scenario: Cancel one of two concurrent tests

- **WHEN** tests A and B use a shared service and A times out with a unary RPC, stream and HTTP body still in progress
- **THEN** only A's calls are interrupted; B can continue using the same healthy transport and its own credentials and metadata

#### Scenario: Cancel one operation or end an attempt normally

- **WHEN** one call receives an explicit signal that aborts, or a test returns with unfinished calls
- **THEN** the first case interrupts only that call; the second closes all calls owned by that attempt without requiring a runner abort event or closing another attempt's channel

#### Scenario: Preserve the runner's actual cancellation capabilities

- **WHEN** Vitest or Node gives a test signal, or Bun supplies only an explicit per-test timeout
- **THEN** managed clients observe the signal or that timeout respectively, and scope exit still ends the attempt without promising early notification of a runner event Bun did not expose

### Requirement: Accept a runner from another package

A runner adapter written outside Tinfra SHALL work with `project.test(runner)` unchanged, owning its resources in each file or using a `project.runtime.host` through the opaque, serializable connection it returns. `conformance.runner` SHALL check that each file runs and releases its own scope, `test.skip` runs nothing, a failed test or release fails the run, and files share a host. It skips retries, `test.only` and cancellation. `tinfra test --runner` SHALL start only the built-in runners.

#### Scenario: What a host starts

- **WHEN** the caller opens `project.runtime.host(names, { preload })`
- **THEN** only what `preload` lists starts before it resolves; the rest of `names` starts once, when a worker first asks for it, and a name outside them is refused
- **AND** the `connection` of the host, which the adapter returns from `connection()`, is a secret of the run that no application process or report receives

#### Scenario: A fourth runner run directly

- **WHEN** a package outside this repository implements `Runner` for another test runner and passes it to `project.test`
- **THEN** its tests receive typed bindings and each file owns and releases its resources, with no name, option or branch added to Tinfra

#### Scenario: A fourth runner with several workers

- **WHEN** the author opens `project.runtime.host`, starts the runner and hands the connection of the host to two workers
- **THEN** both share the session resources of that host, keep their private copies apart, and the host releases everything when it closes

#### Scenario: Prove an adapter from outside

- **WHEN** a package outside this repository installs the packed `tinfra` and runs `conformance.runner` on its adapter
- **THEN** the suite uses only public entries, runs both paths and passes for an adapter that keeps the port

#### Scenario: An adapter that breaks the port

- **WHEN** an adapter ignores the cancellation of a test or drops its failure
- **THEN** `conformance.runner` fails and names the broken rule

### Requirement: Give a test time to start its resources

When the project sets no test limit, a Vitest or `bun:test` run of `tinfra test` or `testProjects` SHALL give each test 60,000 ms. It SHALL NOT replace a limit the project or a test sets. A Vitest config with `test.projects`, a runner started directly and `node:test` SHALL keep the runner's own limit.

#### Scenario: A slow first start

- **WHEN** a project with no test limit runs a test that takes longer than 5 seconds under `tinfra test`
- **THEN** the test passes with Vitest and with Bun

#### Scenario: The project sets a limit

- **WHEN** a Vitest config, `setDefaultTimeout` of Bun or one test sets a limit, also one of exactly 5,000 ms
- **THEN** that limit applies

#### Scenario: Vitest projects

- **WHEN** a Vitest config has `test.projects` and no limit
- **THEN** Vitest's own limit applies

### Requirement: Give each consumer its own view of a shared client

A client factory MAY state `scoped`. The client SHALL be made once; each test that uses the binding SHALL receive its own view, and a direct session or script one for its life. The signal of the view SHALL abort when that consumer ends, and SHALL NOT affect the client or other views. A disposable view SHALL be released before the client. Factories of longer-lived values SHALL receive the client.

#### Scenario: Two tests share one client

- **WHEN** two concurrent tests call through `http.bind` and one of them ends
- **THEN** only its pending calls are cancelled, and the other test completes on the same client

#### Scenario: A view that cannot be made

- **WHEN** `scoped` fails for one test
- **THEN** that test fails, and the client is still released once

## REMOVED Requirements

### Requirement: Keep a stack alive until stopped

**Reason:** `up` is replaced by the `project.start` handle of `Choose the owner of the environment`.

**Migration:** Replace `up({ needs })` with `start({ needs })`, `use` with `values` and `get`, and `stop()` with `close()` or `await using`.
