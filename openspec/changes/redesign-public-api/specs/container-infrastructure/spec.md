# Proposed 1.0 delta: declarative infrastructure ([D02, D09–D13](../../plan.md), ADRs 0011–0013, 0027)

## MODIFIED Requirements

### Requirement: Define container resources

`tinfra/resources` factories SHALL return inert descriptions. PostgreSQL, MySQL, MongoDB and key-value resources SHALL own their technology options and accept applicable execution overrides in a common `container` block. Relational resources SHALL use their declared schema, migration and driver for typed access and isolation. Isolation requires database creation privileges. Pinned host ports can collide; the default is dynamic.

#### Scenario: Override a resource default

- **WHEN** a caller supplies a supported image, port, environment or readiness timeout override
- **THEN** the resource uses that override without requiring a new binding option or loading another technology's SDK

#### Scenario: Configure a relational resource

- **WHEN** `postgres` receives `schema`, `migrate` and `container.image` and the binding requests test isolation
- **THEN** row types come from the schema, migration targets the template, the image override affects execution only, and declaring the resource opens no connection

#### Scenario: Avoid contradictory credentials and addresses

- **WHEN** a generic environment override contradicts a technology-owned database name, credential or listening port used to derive outputs or readiness
- **THEN** planning identifies the conflicting keys without printing secrets, before provisioning a server whose URL or probe would be wrong

#### Scenario: Isolate a MySQL resource

- **WHEN** a caller declares MySQL with migration instructions and binds it with `isolate: 'test'`
- **THEN** the migration runs once against a private template, each test gets its own migrated copy, and normal teardown removes the copies and template

#### Scenario: Wait for MySQL over TCP

- **WHEN** the server is still in socket-only initialization
- **THEN** the container is not ready until the final server responds over TCP

### Requirement: Wait for readiness with a probe

Containers SHALL support TCP, HTTP and exec readiness with a default probe deadline of 30000 ms unless specialized. Default TCP requires an unambiguous reachable endpoint. HTTP selects an HTTP endpoint and a local path, accepts 2xx or an explicit status and never follows a redirect off target. Preserve stronger built-in probes. `log`, `imageHealth`, `probe`, `all` and `any` follow the common readiness contract.

#### Scenario: Wait with an exec probe

- **WHEN** a container declares an `exec` probe such as `pg_isready`
- **THEN** it waits for exit zero on the target container, fails with `timeout` at the deadline and does not release dependents prematurely

#### Scenario: Default probe

- **WHEN** the container declares one endpoint and no readiness strategy
- **THEN** readiness requires its TCP listener; a portless container needs a non-port strategy and multiple endpoints require an unambiguous selection

#### Scenario: Wait for an image health check

- **WHEN** `imageHealth` is requested
- **THEN** only an actual healthy result suffices; an absent or disabled image check or unsupported inspection fails explicitly rather than falling back to an open port

#### Scenario: Follow logs for the current start

- **WHEN** a `log` condition matches a line produced before the observer attached, or a previous instance logged the same line
- **THEN** only evidence from the current start counts, including its early output; diagnostics are bounded and redacted

### Requirement: Describe the same services in Compose and in code

Compose and code declarations of the same container SHALL agree on image, published target ports, literal environment and ownership. Compose retains its native startup ordering, `up --wait` and session-specific teardown. Code declarations SHALL describe endpoints by logical name, not port-number-derived client names. Compare actual routes rather than relying on identical property spelling.

#### Scenario: Compare a Compose service with its code form

- **WHEN** both declare the same image, container listener and environment variable
- **THEN** these facts and owned status agree without treating a runtime-assigned host port as a configuration difference

#### Scenario: Share the host and port outputs

- **WHEN** a published endpoint is consumed on the host
- **THEN** the endpoint and its corresponding Compose mapping identify the reachable host and mapped port, not the container-internal port; no unpublished endpoint is represented by an empty address

### Requirement: A container resource can carry a typed client

A container SHALL support primary and named managed clients on explicitly compatible endpoints alongside `source` and configured `openapi` output, just like a service. Client creation SHALL use the actual scoped endpoint and not be required for static generation.

#### Scenario: Contract on a container

- **WHEN** a container exposing `url` is bound with `client: http.bind(contract)`
- **THEN** the test receives `{ url, client }` with the contract's operations, independent of whether the contract was generated or handwritten

#### Scenario: Missing endpoint

- **WHEN** the factory requires an output the selected container does not provide
- **THEN** typing or planning rejects the combination rather than guessing a host port

### Requirement: Migrate a database server on start

A declared `migrate` command SHALL run once per newly created, owned effective database after readiness and before dependents start. Use `DATABASE_URL`, `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USER`, `DATABASE_PASSWORD`, `DATABASE_NAME` and applicable libpq variables. Isolated bindings prepare only the template. Tinfra SHALL NOT run an ordinary initialization command on retained or uncertain data.

#### Scenario: Migrate when ready

- **WHEN** two workers request the same new shared ephemeral database
- **THEN** one command prepares it before either dependent starts; a nonzero exit fails the resource and triggers cleanup of owned acquisitions

#### Scenario: Start requires a command

- **WHEN** migration settings omit the executable, use an empty argument vector or provide conflicting policies
- **THEN** reject the declaration before acquisition rather than guessing a command or running two policies

#### Scenario: Recreate an instance rather than a copy

- **WHEN** each `fresh` scope demonstrably creates a new disposable database
- **THEN** each new target is prepared once; a newly started process attached to a reused data volume is not evidence of a new target

#### Scenario: The author of a resource can establish where its data comes from

- **WHEN** a component or adapter owns a database whose storage Tinfra cannot inspect
- **THEN** its author may declare `data: 'new'` to promise a new disposable database on every acquisition, or `data: 'retained'` for data that can outlive it; omission leaves the data uncertain
- **AND** neither declaration can turn borrowed data into owned data or make known persistent storage disposable

#### Scenario: The storage is known to Tinfra

- **WHEN** a built-in database stores its data on a new anonymous volume or uses a writable host bind for it
- **THEN** Tinfra derives the storage policy without a caller option: the anonymous volume is disposable, but a writable host bind is not evidence that the data is new
- **AND** a read-only fixture mounted beside a new database does not make the database persistent

#### Scenario: An existing volume needs a migrator

- **WHEN** the data destination is persistent, reused or of uncertain provenance
- **THEN** reject implicit initialization before invocation; only an explicit persistent-target strategy may invoke an external migrator on an owned target
- **AND** the external tool, not Tinfra, owns locking, history, transaction support and safe replay; an inconclusive outcome is not automatically retried

#### Scenario: A migration is also modeled as a job

- **WHEN** one prepared target has two identifiable owners of the same migration
- **THEN** planning rejects the duplicate rather than invoking it twice; an unrelated seed job may run after preparation, and arbitrary scripts are not assumed equivalent by textual similarity

### Requirement: Run a container on the host network

`container()` SHALL accept `network: 'host'`, which runs the container in the network namespace of the host. Nothing is published: the runtime receives no ports, and an endpoint's port is the port the container listens on at `127.0.0.1`. The outputs SHALL be the declared endpoint outputs only, with no implicit `host`, `port` or `address`. They and the TCP and HTTP readiness probes SHALL use that port.

#### Scenario: Port on the host network

- **WHEN** `container({ image, network: 'host', endpoints: { url: { protocol: 'http', port: 8081 } } })` is acquired
- **THEN** the runtime receives `network: 'host'` and `ports: []`, and the only endpoint output is `url`, at `127.0.0.1:8081`

### Requirement: Reject nonsensical host network options

`container()` SHALL throw when `network` is not `host` and when an endpoint pins a host port with `network: 'host'`. Every container runtime SHALL reject a `ContainerSpec` with `network: 'host'` and a non-empty `ports` before they create anything.

#### Scenario: Pinned host port on the host network

- **WHEN** a container with `network: 'host'` declares an endpoint on port 80 pinned to host port 8080
- **THEN** it throws and names the pinned host port

#### Scenario: Engine receives ports on the host network

- **WHEN** a Docker or Testcontainers runtime runs a spec with `network: 'host'` and `ports: [80]`
- **THEN** it rejects with a message about the host network

### Requirement: Mount host paths

`container()` SHALL accept bind entries in `mounts`, each with a host path as `source`, a container path as `target` and an optional `readOnly`. A relative host path SHALL be resolved against the working directory, and a host path that does not exist SHALL fail the resource before the container is created.

#### Scenario: Read-only bind

- **WHEN** a container is started with `mounts: [{ type: 'bind', source: file, target: '/mnt/seed', readOnly: true }]`
- **THEN** the container reads the file at `/mnt/seed` and cannot write to it

#### Scenario: Relative host path

- **WHEN** a bind uses the host path `./proxy.conf`
- **THEN** the runtime receives that path resolved against the working directory

#### Scenario: Missing host path

- **WHEN** a bind host path does not exist
- **THEN** the resource fails with a message naming the path and no container is created

### Requirement: Back container paths with anonymous volumes

`container()` SHALL accept volume entries in `mounts`, each a container path as `target`, backed by an anonymous volume that every engine removes with the container.

#### Scenario: Anonymous volume

- **WHEN** a container is started with `mounts: [{ type: 'volume', target: '/vol' }]` and then released
- **THEN** `/vol` is writable storage inside it and the volume no longer exists afterwards

### Requirement: Validate mount paths

The `target` paths of `mounts` MUST be absolute, MUST NOT contain `:` and MUST NOT repeat; `container()` SHALL throw otherwise.

#### Scenario: Invalid mount

- **WHEN** a container path is relative, contains `:`, or is used by two mounts
- **THEN** `container()` throws

### Requirement: Bound the stop time

`container()` SHALL accept `stopTimeoutMs`, a whole number of milliseconds from 0 between the stop signal and kill, and SHALL throw for a negative or fractional value.

#### Scenario: Default stop grace

- **WHEN** the owner requests a normal stop without specifying `stopTimeoutMs`
- **THEN** a container has 10,000 ms to exit before forced termination, subject to the remaining cleanup deadline; an earlier exit needs no further wait

#### Scenario: Stop timeout

- **WHEN** a container is started with `stopTimeoutMs: 7000`
- **THEN** the engine reports a stop timeout of 7 seconds for it

#### Scenario: Invalid value

- **WHEN** `stopTimeoutMs` is `-1`
- **THEN** `container()` throws

### Requirement: Check the host options of a container runtime

`conformance.container` SHALL observe bind and volume `mounts`, `capDrop`, `capAdd` and `network: 'host'` on the container a runtime starts, so that a runtime that ignores one of them fails a check instead of starting the container without it. Stop behavior is checked as in `Enforce one graceful shutdown policy`.

#### Scenario: Runtime ignores a read-only bind

- **WHEN** a runtime mounts a `readOnly` bind as writable
- **THEN** the conformance check "binds, anonymous volumes and capabilities" rejects and says the bind was writable

#### Scenario: Runtime ignores the host network

- **WHEN** a runtime runs a server in its own network namespace although the spec asks for `network: 'host'`
- **THEN** the conformance check "host network" rejects because nothing answers on the host port

### Requirement: Refuse ports on the host network in conformance

`conformance.container` SHALL require a runtime to reject `ports` together with `network: 'host'` and to leave no container behind. The check cannot tell a rejection before creation from a container that the runtime creates and then removes.

#### Scenario: Runtime accepts ports on the host network

- **WHEN** a runtime starts a container for `network: 'host'` with `ports: [8080]`
- **THEN** the conformance check "host network" rejects and says the ports were accepted

## ADDED Requirements

### Requirement: Declare who owns persistent migration history

An external migrator SHALL run on owned persistent data only when declared as `migrate: { command, history: 'migrator' }`, and only when that data is acquired to run services or tests, never to introspect. The label assigns locking, history and safe replay to that tool without certifying them. A plain command on retained data SHALL fail the acquisition before any invocation. Borrowed data SHALL never be migrated by Tinfra.

#### Scenario: Migrate owned persistent data

- **WHEN** an owned retained database declares `history: 'migrator'`
- **THEN** the command runs once for that acquisition and an inconclusive outcome is not retried

#### Scenario: The declaration is missing or the data borrowed

- **WHEN** retained data has a plain command, or the target is borrowed
- **THEN** nothing is invoked, and the retained case fails the acquisition instead of starting without its migration

### Requirement: Publish only declared endpoints

`container` SHALL accept exactly one of `image` and `build`, and named `endpoints` carrying a protocol and container port. Each published endpoint SHALL default to a free loopback host port unless pinned. Outputs SHALL reflect actual declared capabilities; a portless workload SHALL NOT promise a port, address or URL. Host networking cannot publish remapped ports.

#### Scenario: Two listeners on one process

- **WHEN** a resource declares `url` for NATS on 4222 and `monitor` for HTTP on 8222
- **THEN** both names are available through `ref`, only `monitor` is eligible for the HTTP readiness path, and a misspelled name is rejected

#### Scenario: A portless workload

- **WHEN** a container uses an exec probe without declaring endpoints
- **THEN** no fictitious `port` or `address` is inferred or returned and a reference to either fails before launch

#### Scenario: Reject invalid host configuration

- **WHEN** host networking is unavailable, a host-network container requests port remapping, both image sources are present, or a build specifies an image pull policy
- **THEN** the engine is not asked to provision an incompatible container

### Requirement: Make storage ownership explicit

Typed `mounts` SHALL separate host binds (`source`, `target`, `readOnly`) from anonymous volumes (`target`). The same checks SHALL apply to generic and specialized declarations. Keep host paths and persistent data separate from disposable volumes. A capability override SHALL NOT grant privileged mode or permit arbitrary engine flags.

#### Scenario: Validate before creating a container

- **WHEN** a bind source is missing, a target is relative, two mounts reuse a target or a capability is invalid
- **THEN** fail before creation without creating a host directory, regardless of engine

#### Scenario: Release a mixed mount set

- **WHEN** a read-only host bind and an anonymous writable volume are mounted
- **THEN** the bind is read-only, teardown deletes the owned anonymous volume, and the original host files and retained storage are not deleted

### Requirement: Enforce one graceful shutdown policy

On ordinary teardown the engine SHALL request graceful stop using the configured stop signal, allow the `stopTimeoutMs` grace period, force termination only if needed and remove the owned container and anonymous volumes. An engine taking whole seconds SHALL use zero for zero and ceiling division by 1000 for positive milliseconds. The separate overall cleanup deadline still bounds the work.

#### Scenario: Never truncate grace

- **WHEN** the engine accepts only whole seconds and the requested grace is 0, 500, 1500 or 5000 ms
- **THEN** it uses 0, 1, 2 or 5 seconds respectively; a native millisecond engine uses the original value and omission keeps the documented default

#### Scenario: A cooperative process exits

- **WHEN** a process records its stop signal, flushes data and exits inside the grace period
- **THEN** the flush completes before removal, with no unconditional forced removal first; test this with Docker CLI, Engine API and Testcontainers

#### Scenario: A process ignores stop

- **WHEN** the effective grace expires while the process remains alive
- **THEN** bounded termination and removal follow, and an exhausted cleanup deadline or unconfirmed removal is reported rather than silently considered a clean release

### Requirement: Extend the catalog through existing ports

A reusable resource SHALL be expressible as a function returning a declaration. Capability authors SHALL be able to describe outputs, readiness and optional driver or isolation ports without acquiring resources, repeating output names unnecessarily or adding a technology branch to `bind`. Engines SHALL implement the common conformance contract or reject unsupported capabilities explicitly.

#### Scenario: Swap engine or supply a custom resource

- **WHEN** an independently defined two-endpoint container is acquired through two compatible engines
- **THEN** the same declaration and test use identical typed endpoint names, readiness, exposure, cancellation and ownership rules, with no engine SDK required for declaration
