# Proposed 1.0 delta: environment ownership ([D02–D04, D06, pending P03–P06](../../plan.md), ADRs 0010, 0012)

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

### Requirement: Release resources on completion and failure

The session SHALL register owned leases before readiness, release in dependency-safe reverse order and preserve cleanup failures. Failed acquisition SHALL unwind partial work, never expose an unready endpoint, invalidate another live user's lease or silently retry. The choice between rejecting subsequent requests and admitting a new explicit request after confirmed cleanup remains P04.

#### Scenario: A later resource fails

- **WHEN** a resource fails after acquiring dependencies used only by the failed acquisition
- **THEN** its partial leases and those exclusive dependencies are released without hiding the original error

#### Scenario: Two callers await the same failure

- **WHEN** two workers request the same new node and its readiness fails
- **THEN** both receive failure, the partial node is cleaned once, and no new acquisition races its cleanup or receives its stale result
- **AND** if the session must end, it reports that failure to affected callers before unwinding their leases; a still-running branch never silently loses its dependencies

#### Scenario: A cached resource dies after readiness

- **WHEN** a live lease reports terminal failure
- **THEN** the session is failed and cleaned up and no later request receives the dead endpoint as ready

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

`project.test(runner)` SHALL offer the same selection and lifecycle semantics on Vitest, `node:test` and `bun:test`. The runner SHALL retain test discovery, filtering, retries, timeouts and reporting. The integration SHALL distinguish a managed run from an explicitly local one. Resources shared by a managed run SHALL be requested from its host, not silently reacquired in a worker.

#### Scenario: Run an example directly with Vitest

- **WHEN** a test that requires the managed host is run without a usable host connection
- **THEN** it reports the missing managed context rather than silently starting another copy of the infrastructure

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

### Requirement: Open nested scopes for a test run

The proposed advanced runtime SHALL retain manual session, suite and test scope control, including opening a test directly under a session. A child SHALL NOT create a private substitute for a missing shared resource. Closing a parent SHALL close its open children first and release only what it owns, idempotently.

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

## ADDED Requirements

### Requirement: Choose the owner of the environment

`project.run` SHALL bracket its callback and return its result. `project.start` SHALL offer one long-lived handle with selected `values`, incremental `get`, idempotent explicit release and `Symbol.asyncDispose`. Both SHALL honor cancellation and an empty initial selection. Managed tests SHALL use the same acquisition rules. Exact release names, low-level paths and process-signal policy remain P06.

#### Scenario: Run a bounded script

- **WHEN** `project.run({ needs: ['api'] }, fn)` finishes startup and `fn` returns, throws or is aborted
- **THEN** `fn` receives the selected values and execution context, the scope closes and the value or failure is preserved alongside any cleanup errors

#### Scenario: Startup fails before the callback

- **WHEN** a required service fails readiness before `project.run` can invoke `fn`
- **THEN** `fn` is not called, partial owned leases are released and any cleanup failures accompany the acquisition error

#### Scenario: Avoid collisions and duplicate release

- **WHEN** a project has bindings called `get` and `close` and a user closes the handle manually and via `await using`
- **THEN** `env.values.get` and `env.values.close` remain bindings, neither shadows a handle operation, and resources are released only once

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
