# Specification Delta

## Purpose

Resources that run an on-demand component as a local process owned by a Tinfra session, so a test can use an engine without a container. Covers how they are declared, started, isolated and released, and the limits of the builtin PGlite and Valkey WASM resources. Fetching, verifying and caching component files belong to the component distribution and cache capabilities.

## ADDED Requirements

### Requirement: One declaration for every component resource

**Status: proposed.** Tinfra SHALL provide `defineComponentResource({ name, component, entry, outputs, ...drivers })`. Builtin, third-party and local component resources MUST use it and behave alike in binding, lifecycle and drivers. References: ADR 0010, ADR 0012; specification §9.

#### Scenario: A local third-party resource

- **WHEN** a project declares a resource over its own component and binds it
- **THEN** `ref` to its outputs, readiness, release and `fresh` behave as for a builtin, without registration inside Tinfra

### Requirement: Component resource declarations are inspectable

**Status: proposed.** `component` SHALL be a `defineComponent` declaration, `entry` a logical path in its manifest, `outputs` named strings dependents may reference, and `drivers` existing resource capabilities (typed client, introspection, migration, stores). A declaration MUST be inspectable without fetching, importing or launching the component. References: ADR 0010.

#### Scenario: Inspect without side effects

- **WHEN** a program or plan reads a declaration
- **THEN** it sees the name, component identity, entry, outputs and capabilities, and nothing is fetched or started

#### Scenario: Invalid declaration

- **WHEN** `entry` is not a file in the manifest, or an output name is duplicated or reserved
- **THEN** the declaration is rejected naming the resource and the field, and nothing is started

### Requirement: A component resource is an owned, scoped lease

**Status: proposed.** Acquiring a component resource SHALL yield an owned Resource Provider Lease (ADR 0010) limited to the scope that acquired it, registered for release as soon as the process exists. The component MUST be available and verified before any of its code runs. A process that exits while the lease is held SHALL fail the lease.

#### Scenario: Component cannot be obtained

- **WHEN** the component is not cached and cannot be fetched or fails verification
- **THEN** acquisition fails naming the resource and component, no component code runs, and resources already acquired are released

#### Scenario: The process dies during a test

- **WHEN** the component process exits while the session is using it
- **THEN** the session fails with the resource id and the exit status, and releases the rest

### Requirement: Fresh component instances are independent

**Status: proposed.** A component resource SHALL support `fresh: 'test'` and `fresh: 'suite'` with the existing environment-lifecycle semantics. Each instance MUST have its own process, endpoint, outputs and mutable state; instances MUST NOT write to cached component files or to each other, even when one is prepared by copying another's initial state.

#### Scenario: Two fresh instances

- **WHEN** two concurrent tests of a `fresh: 'test'` binding write the same key or table
- **THEN** each reads only its own data, both endpoints differ, and both instances are released when their tests end

#### Scenario: Nothing persists

- **WHEN** a resource is released and acquired again
- **THEN** the new instance has no data from the previous one and the cached component is unchanged

### Requirement: Versioned and bounded child protocol

**Status: proposed.** The provider and the component process SHALL exchange start, ready-with-outputs and failure messages over a protocol that carries a version. Messages and retained process diagnostics MUST be size-bounded, and every exchange time-bounded. An unsupported version, or a malformed, oversized or out-of-order message, MUST fail the resource and terminate the process. References: specification §9 (versioned protocol, bounded communication).

#### Scenario: Version mismatch

- **WHEN** a component entry speaks a protocol version Tinfra does not support
- **THEN** acquisition fails naming the resource and both versions, and no process remains

#### Scenario: Invalid or oversized message

- **WHEN** the process sends a malformed message or one above the limit
- **THEN** the resource fails and the process is terminated

#### Scenario: A noisy engine

- **WHEN** the engine writes large logs directly to its standard streams and then fails to start
- **THEN** the error carries only a bounded tail of them and the logs do not corrupt the protocol

### Requirement: Local launch adapter for trusted components

**Status: proposed.** Component processes SHALL be started through a launch adapter; the provided adapter runs them on the local host, outside the test process, with a runtime Tinfra supports. Only declared entries of verified components SHALL be launched, without shell interpretation and without resolving packages outside the component or installing any at run time. References: ADR 0010; engineering policy (project plugins are trusted executable code).

#### Scenario: The test blocks its event loop

- **WHEN** a test synchronously spawns a command that connects to the resource
- **THEN** the resource answers and the command completes

#### Scenario: Package missing from the component

- **WHEN** the entry imports a package that the component does not contain, and a copy exists in a parent directory or a registry
- **THEN** startup fails naming the package and that copy is not executed

### Requirement: Ready only when the own endpoint serves

**Status: proposed.** A component resource SHALL become ready only after the process it launched reports exactly the declared outputs and its own endpoint answers the resource's protocol, within the binding's readiness deadline. Dependents MUST NOT start earlier.

#### Scenario: Readiness deadline

- **WHEN** the process runs but is not ready within the deadline
- **THEN** the resource fails in the ready phase and the process is terminated

#### Scenario: Outputs do not match

- **WHEN** the process reports a missing or undeclared output
- **THEN** the resource fails naming the output, without printing output values

### Requirement: Clean cancellation and release

**Status: proposed.** Release MUST be idempotent, stop the component process and every process it started in its group, free its endpoint and remove its mutable state. It SHALL request a graceful stop and force termination after a bounded time. Cancellation at any stage, including fetch, launch and readiness, SHALL end the same way. Cleanup failures SHALL be reported without replacing the original error. References: ADR 0010.

#### Scenario: Abort during startup

- **WHEN** the session is aborted while a component resource is starting
- **THEN** it rejects with the abort reason and no process, listener or temporary state of it remains

#### Scenario: A process ignores the stop request

- **WHEN** the component does not exit after being asked to
- **THEN** it is force-terminated within the release deadline

### Requirement: Recover from a lost owner

**Status: proposed.** A component process MUST NOT outlive the process that owns its lease, even if the owner is killed without running cleanup and even if the engine is busy. Temporary state left by dead owners SHALL be removed by the existing leftover sweep, which MUST NOT touch state of a living or unidentifiable owner. References: ADR 0010; crash-recovery.

#### Scenario: The owner is killed during work

- **WHEN** the owner is killed with `SIGKILL` while the engine is executing a long request
- **THEN** the component process terminates and its port becomes free

#### Scenario: Next session

- **WHEN** a later session or the sweep command finds state of a dead owner
- **THEN** it removes that state and leaves state of running sessions in place

### Requirement: Component processes are not sandboxed

**Status: proposed.** Component code SHALL be documented and treated as trusted code running with the user's privileges. Tinfra MUST NOT describe process separation, WebAssembly or integrity verification as a security sandbox or as proof that a component is safe. References: specification §9.

#### Scenario: Declaring a third-party component

- **WHEN** a user reads the documentation or API description of `defineComponentResource`
- **THEN** it states that the component can access what the user can, and that verification only proves the files match the declaration

### Requirement: Embedded engines are opt-in

**Status: proposed.** `postgres()`, `redis()` and `valkey()` SHALL keep their container behavior and defaults. `pglite()` and `valkeyWasm()` SHALL be separate resources that a project selects explicitly; Tinfra MUST NOT substitute one for a container resource, including when no container engine is available. A project that does not use them SHALL NOT fetch their components.

#### Scenario: Existing project

- **WHEN** a project binds `postgres()` or `redis()` after upgrading
- **THEN** it runs in a container as before and no component is fetched

#### Scenario: No container engine

- **WHEN** `postgres()` is bound and no container engine is available
- **THEN** it fails as before and does not fall back to `pglite()`

### Requirement: PGlite serves one client connection

**Status: proposed.** `pglite()` SHALL accept one client connection at a time and MUST refuse a concurrent second one, because connections would share one database session and can receive each other's results. Its typed client and migrations SHALL work within that limit without the user configuring pool size, and the documentation MUST state that applications and dependents must use a single connection.

#### Scenario: A second connection

- **WHEN** a client connects while another is connected
- **THEN** the second is refused with an error and the first one's session and results are unaffected

#### Scenario: Sequential clients

- **WHEN** a client disconnects and another connects
- **THEN** the second is accepted and sees the committed data

#### Scenario: Large and extended-protocol requests

- **WHEN** the single connection sends large parameters, prepared statements, cursors and transactions
- **THEN** every result matches its own request

### Requirement: PGlite refuses database isolation

**Status: proposed.** `pglite()` MUST NOT be isolated by creating or cloning databases on one server, because its socket maps every database name and credential to the same database. Planning SHALL reject `isolate` and `keep` with `isolation_unsupported`, pointing to `fresh`, before anything starts. References: database-isolation; ADR 0010.

#### Scenario: Isolate is requested

- **WHEN** a `pglite()` binding sets `isolate: 'test'` or `'suite'`
- **THEN** planning fails with `isolation_unsupported`, names `fresh`, and starts nothing

#### Scenario: Fresh is requested

- **WHEN** the binding sets `fresh: 'test'` instead
- **THEN** each test gets an independent database

### Requirement: PGlite offers only features it can honor

**Status: proposed.** `pglite()` SHALL offer no option for database names, users or multiple databases, and typed options it cannot honor MUST fail. Its documentation MUST state that it is not a PostgreSQL server replacement, including for cross-connection `LISTEN`/`NOTIFY` and advisory locks. References: ADR 0010.

#### Scenario: Unsupported option

- **WHEN** a declaration passes a database name or user to `pglite()`
- **THEN** it is rejected before anything starts

### Requirement: PGlite migrations and extensions

**Status: proposed.** `pglite()` SHALL apply a declared migration to every new instance before it is ready, with the same database environment variables as `postgres()`, and fail the resource if it fails. Extensions MUST be selected in the declaration and contained in the verified component; none SHALL be downloaded at run time, and an unavailable one MUST fail startup naming it.

#### Scenario: Fresh instances are migrated

- **WHEN** a `fresh: 'test'` binding declares a migration
- **THEN** every test sees the migrated schema and none sees another test's rows

#### Scenario: Migration fails

- **WHEN** the migration command exits non-zero
- **THEN** the resource fails before dependents start and the instance is released

#### Scenario: Selected extension

- **WHEN** the declaration selects a packaged extension such as `pgcrypto`
- **THEN** a migration can `CREATE EXTENSION` it offline once the component is cached

#### Scenario: Unavailable extension

- **WHEN** the declaration selects an extension the component does not contain
- **THEN** startup fails naming the extension

### Requirement: Valkey WASM owns its endpoint

**Status: proposed.** `valkeyWasm()` SHALL select a concrete free loopback port, never pass port 0 to the engine, and MUST NOT report ready unless the server answering there is the instance it launched; the engine reports success even when the port is busy. A collision SHALL be retried a bounded number of times, then fail. It SHALL use the existing key-value store behavior and state the features it does not support, including `BGSAVE` persistence.

#### Scenario: The selected port is taken

- **WHEN** another server occupies the port before the engine listens
- **THEN** the resource uses another port or fails, and never returns a URL to the other server

#### Scenario: Parallel fresh instances

- **WHEN** several `valkeyWasm()` instances start at once
- **THEN** each gets its own port and data

### Requirement: Embedded engine release gates

**Status: proposed.** `pglite()` and `valkeyWasm()` MUST NOT be released until their scenarios pass using only pinned, unmodified component files and public engine APIs: no patched files, replaced internals or runtime monkey-patching.

#### Scenario: Only a private patch would pass

- **WHEN** an engine passes only with a modified file or an overridden internal method
- **THEN** the gate fails and the resource stays unreleased until a supported upstream version passes

### Requirement: Valkey WASM latency and runtime gate

**Status: proposed.** `valkeyWasm()` MUST NOT be released unless median sequential latency on loopback is below 10 ms (tested engine: about 100 ms) and its scenarios pass on every runtime Tinfra supports, including Bun (tested engine did not start on Bun 1.5.0). Narrowing runtime support or relaxing the bound requires explicit maintainer approval.

#### Scenario: Sequential latency

- **WHEN** 1000 commands are sent one after another on one connection
- **THEN** the median latency is below 10 ms

#### Scenario: Supported runtimes

- **WHEN** the lifecycle, data and latency scenarios run on Node and on Bun
- **THEN** all pass on both, or the resource is not released
