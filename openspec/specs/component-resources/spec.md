# component-resources Specification

## Purpose

Resources that run an on-demand component as a local process owned by a Tinfra session, so a test can use an engine without a container. Covers how they are declared, started, isolated and released. Fetching, verifying and caching component files belong to the component distribution and cache capabilities.

## Requirements

### Requirement: One declaration for every component resource

Tinfra SHALL provide `defineComponentResource({ name, component, entry?, outputs, inputs?, ready?, migrate?, ...drivers })` from `tinfra`. Third-party and local component resources MUST use it and behave like other resources in binding, lifecycle and drivers.

#### Scenario: A local third-party resource

- **WHEN** a project declares a resource over its own component and binds it
- **THEN** `ref` to its outputs, readiness, release and `fresh` behave as for any resource, without registration inside Tinfra

### Requirement: Component resource declarations are inspectable

`component` SHALL be a `defineComponent` declaration, `entry` a file in its manifest (default: the component's entry), `outputs` named strings dependents may reference, and the drivers the existing resource capabilities. An output `url` SHALL be required for `tcp` or `http` readiness and for drivers. A declaration MUST be inspectable without fetching, importing or launching the component.

#### Scenario: Inspect without side effects

- **WHEN** a program or plan reads a declaration
- **THEN** it sees the name, component identity, entry, outputs and capabilities, and nothing is fetched or started

#### Scenario: Invalid declaration

- **WHEN** `entry` is not a file in the manifest, or an output or input name is empty, duplicated or starts with `tinfra.`
- **THEN** the declaration is rejected naming the resource and the field, and nothing is started

### Requirement: A component resource is an owned, scoped lease

Acquiring a component resource SHALL yield an owned Resource Provider Lease (ADR 0010) limited to the scope that acquired it, registered for release as soon as the process exists. The component MUST be available and verified before any of its code runs. A process that exits while the lease is held SHALL fail the lease.

#### Scenario: Component cannot be obtained

- **WHEN** the component is not cached and cannot be fetched or fails verification
- **THEN** acquisition fails naming the binding and the component, no component code runs, and resources already acquired are released

#### Scenario: The process dies during a test

- **WHEN** the component process exits while the session is using it
- **THEN** the session fails with the resource name and the exit status, and releases the rest

### Requirement: Fresh component instances are independent

A component resource SHALL support `fresh: 'test'` and `fresh: 'suite'` with the existing environment-lifecycle semantics. Each instance MUST have its own process, outputs and private writable `directory`, removed on release. A component MUST NOT write among its cached files; `runComponentResourceConformance` SHALL fail one that does.

#### Scenario: Two fresh instances

- **WHEN** two concurrent tests of a `fresh: 'test'` binding write the same key or table
- **THEN** each reads only its own data, both endpoints differ, and both instances are released when their tests end

#### Scenario: Nothing persists

- **WHEN** a resource is released and acquired again
- **THEN** the new instance has no data from the previous one and the cached component is unchanged

### Requirement: Versioned and bounded child protocol

The provider and the component process SHALL exchange one start message and one `ready` or `failed` reply over protocol version 1. A reply and the retained process output SHALL each be bounded to 64 KiB, and the wait for the reply to at most 30 seconds. An unsupported version, or a malformed, oversized or second message, MUST fail the resource and terminate the process. The entry SHALL export `protocol = 1` and `start({ directory, inputs, signal })`, which returns `{ outputs, stop? }`.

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

Component processes SHALL run on the local host, outside the test process, under the current Node or Bun runtime when the component declares it, else the other one from `PATH`. Only a file of a verified component SHALL be launched, without shell interpretation, with its own `HOME` and temporary directory, and without installing packages. It imports only runtime built-ins and component files by relative path: an import by package name is refused.

#### Scenario: The test blocks its event loop

- **WHEN** a test synchronously spawns a command that connects to the resource
- **THEN** the resource answers and the command completes

#### Scenario: Package missing from the component

- **WHEN** the entry imports a package that the component does not contain, and a copy exists in a parent directory or a registry
- **THEN** startup fails naming the package and that copy is not executed

### Requirement: Ready only when the own endpoint serves

A component resource SHALL become ready only after its process reports exactly the declared outputs, any `url` output points at loopback, and the readiness check passes (`tcp` by default, `http` or a `probe`) within `ready.timeoutMs` (default 30 seconds). Dependents MUST NOT start earlier. Tinfra does not yet check that the `url` belongs to the launched process.

#### Scenario: Readiness deadline

- **WHEN** the process runs but is not ready within the deadline
- **THEN** the resource fails in the ready phase and the process is terminated

#### Scenario: Outputs do not match

- **WHEN** the process reports a missing or undeclared output
- **THEN** the resource fails naming the output, without printing output values

### Requirement: Clean cancellation and release

Release MUST be idempotent, stop the component process and every process it started in its group, free its endpoint and remove its mutable state. It SHALL request a graceful stop and force termination after a bounded time. Cancellation at any stage, including fetch, launch and readiness, SHALL end the same way. Cleanup failures SHALL be reported without replacing the original error.

#### Scenario: Abort during startup

- **WHEN** the session is aborted while a component resource is starting
- **THEN** it rejects with the abort reason and no process, listener or temporary state of it remains

#### Scenario: A process ignores the stop request

- **WHEN** the component does not exit after being asked to
- **THEN** it is force-terminated within the release deadline

### Requirement: Recover from a lost owner

A component process MUST NOT outlive the process that owns its lease, even if the owner is killed without running cleanup and even if the engine is busy. Temporary state left by dead owners SHALL be removed by the existing leftover sweep, which MUST NOT touch state of a living or unidentifiable owner.

#### Scenario: The owner is killed during work

- **WHEN** the owner is killed with `SIGKILL` while the engine is executing a long request
- **THEN** the component process terminates and its port becomes free

#### Scenario: Next session

- **WHEN** a later session or `clean` finds state of a dead owner
- **THEN** it removes that state and leaves state of running sessions in place

### Requirement: Component processes are not sandboxed

Component code SHALL be documented and treated as trusted code running with the user's privileges. Tinfra MUST NOT describe process separation, WebAssembly or integrity verification as a security sandbox or as proof that a component is safe.

#### Scenario: Declaring a third-party component

- **WHEN** a user reads the documentation or API description of `defineComponentResource`
- **THEN** it states that the component can access what the user can, and that verification only proves the files match the declaration
