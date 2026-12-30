## Purpose

Describe the implemented container engines, resource definitions and Compose integration. Evidence: `packages/tinfra/README.md`, `packages/tinfra/test/infrastructure/` and `packages/tinfra/test/project/compose/`.

## Requirements

### Requirement: Choose a container engine

Container resources SHALL run through a container runtime port with Docker CLI, Docker Engine API and Testcontainers implementations. Optional engine peers SHALL be loaded when needed rather than on package import.

#### Scenario: Select Docker API

- **WHEN** a project selects `docker({ via: 'api' })`
- **THEN** operations use the Docker Engine API and load the optional `dockerode` peer on first use

### Requirement: Define container resources

`tinfra` SHALL export `postgres()`, `mysql()` and `redis()` container resources with technology-specific defaults and common overrides. An unspecified host port SHALL be chosen freely; an explicitly pinned host port may collide across sessions. A relational resource SHALL offer introspection, a typed client and per-test isolation through the database driver that matches its technology, and SHALL connect as an account that may create databases, because isolation needs it.

#### Scenario: Override a resource default

- **WHEN** a caller supplies an image, port, environment or readiness timeout override
- **THEN** the resource uses that supplied option instead of its corresponding default

#### Scenario: Isolate a MySQL resource

- **WHEN** a test binds `mysql()` with `isolate: 'test'` and a migration command
- **THEN** the command runs once on a template, each test gets its own migrated database, and none is left once the session ends

#### Scenario: Wait for MySQL over TCP

- **WHEN** the MySQL container is still in its initialization phase, where its temporary server listens only on a socket
- **THEN** the resource is not ready until the server answers over TCP

### Requirement: Analyze Compose statically

Compose import SHALL parse and merge supported files and inline fragments, including `!override` and `!reset`, and interpolate using the importer's environment and the project `.env` without starting services.

#### Scenario: Encounter an unsupported Compose key

- **WHEN** a service uses a key outside the supported Compose subset
- **THEN** analysis reports a diagnostic identifying the service and key

### Requirement: Execute and type Compose infrastructure

Compose execution SHALL use real `docker compose` with a session-specific project, `up --wait` and `down -v` on release. Published host ports SHALL be random even when the file pins one.

#### Scenario: Generate Compose types

- **WHEN** `tinfra compose <name>` renders an infrastructure definition
- **THEN** it writes `.tinfra/<name>/infra.ts` with service outputs, including host and published port outputs where applicable

#### Scenario: Release a Compose session

- **WHEN** the session releases its Compose stack
- **THEN** Tinfra invokes `docker compose down -v` for that session's project

### Requirement: Bound Compose analysis and interpolation

Static analysis SHALL read `.env` beside the first input file, or from the working directory when no file is supplied, with explicitly supplied variables taking precedence. It SHALL interpolate each input before merging and report unresolved supported variable expressions. The supported interpolation forms are `${NAME}`, `${NAME:-default}`, `${NAME:?message}` and `$$`; this is not a claim of full Compose interpolation compatibility.

#### Scenario: Resolve an explicit override

- **WHEN** both the project `.env` and importer options define the same variable
- **THEN** static interpolation uses the importer option

#### Scenario: Reject unsafe or unsupported topology

- **WHEN** a service uses an unsupported key such as `privileged`, `network_mode` or host volumes, or lacks a nonempty image
- **THEN** analysis reports a diagnostic rather than accepting that service

#### Scenario: Validate published ports and hints

- **WHEN** ports are declared
- **THEN** analysis accepts valid TCP container ports and exposes the first as `port` and each as `port<container>`; `x-tinfra` accepts string `schema` and `source` hints

### Requirement: Isolate Compose stack lifetimes

Compose service bindings in one session SHALL share a stack, and release SHALL stop it when the last shared service lease is released. The generated Compose type file SHALL describe the analyzed service names and outputs; check mode SHALL report drift without rewriting that file.

#### Scenario: Multiple bindings share a stack

- **WHEN** two Compose services are acquired in the same session and one is released
- **THEN** the stack remains until the final lease is released

#### Scenario: A Compose command fails

- **WHEN** a Docker Compose command exits unsuccessfully
- **THEN** its diagnostic retains bounded stderr with configured environment values redacted

The generated override labels services with `tinfra.session`, but the stack cleanup invokes `down` by session project without independently verifying the label; label-verified cleanup is not established by this implementation.

Evidence: [ADR 0011](../../../docs/decisions/0011-container-adapters.md), [ADR 0013](../../../docs/decisions/0013-infrastructure-importers-and-database-types.md), [Compose reader](../../../packages/tinfra/src/sources/compose/source/read.ts), [topology validation](../../../packages/tinfra/src/sources/compose/topology/validate.ts), [stack lifetime](../../../packages/tinfra/src/infrastructure/engines/compose/stack/lifetime.ts) and [tests](../../../packages/tinfra/test/project/compose/). Static merge covers a documented subset and may diverge from Docker Compose outside it. Docker access is privileged; static validation is not a sandbox.

### Requirement: Wait for readiness with a probe

A container resource SHALL declare readiness as a probe: `tcp` (the published port accepts a connection), `exec` (a command run in the container exits successfully) or `http` (a request to a path answers as expected), each with an optional `timeoutMs` that defaults to 30 seconds. A resource SHALL NOT be handed to a test before its probe succeeds. This describes implemented behavior.

#### Scenario: Wait with an exec probe

- **WHEN** a resource declares an `exec` probe such as `pg_isready`
- **THEN** the environment retries the command until it succeeds or the deadline passes, and fails with a `timeout` error in the second case

#### Scenario: Default probe

- **WHEN** a container resource declares no readiness
- **THEN** it is ready when its published port accepts a TCP connection

### Requirement: Control image pulls

A container resource SHALL accept `pull: 'missing' | 'always' | 'never'`, defaulting to `missing`. `missing` pulls only an absent image, `always` pulls before every run and `never` fails when the image is absent. This describes implemented behavior.

#### Scenario: Never pull an absent image

- **WHEN** a resource declares `pull: 'never'` and the image is not present locally
- **THEN** starting fails naming the image, without a pull attempt

### Requirement: Describe the same services in Compose and in code

A service described in a Compose file and the same service described with `container()` SHALL yield the same image, published container ports and literal environment, and the same resource ownership. Ordering and waiting (`depends_on`, `healthcheck`, `command`) belong to Compose (`up --wait`) and are not compared. This describes implemented behavior (ADR 0013, point 8).

#### Scenario: Compare a Compose service with its code form

- **WHEN** a Compose file declares a service with an image, a published port and an environment variable, and a `container()` declares the same
- **THEN** both describe the same image, port and environment, and both resources are owned

#### Scenario: Share the host and port outputs

- **WHEN** a Compose service publishes a port and the code form does the same
- **THEN** both resources expose `host` and `port` (Compose also exposes `port<N>`, code also exposes `address`)

### Requirement: Build an image from a Dockerfile

A container resource SHALL accept `build: { context, dockerfile?, target?, args? }` instead of `image`; it SHALL declare exactly one of the two. Each Docker engine SHALL build the image before the first run of the session, honor the context's `.dockerignore`, and run the container from the image it built. The same options SHALL give the same image reference, so Docker's layer cache applies across sessions. A failed build SHALL fail the resource with the build output's last lines.

#### Scenario: Run a project image

- **WHEN** a resource declares `build: { context: '.' }` and the Dockerfile builds
- **THEN** a container from that image runs with the declared port, readiness and environment, as with `image`

#### Scenario: The build fails

- **WHEN** the Dockerfile has an error
- **THEN** the resource fails, the message includes the end of the build output and no container is started

#### Scenario: A second session

- **WHEN** a second session builds the same options and nothing changed
- **THEN** the build reuses Docker's cache and finishes without rebuilding layers

### Requirement: A container resource can carry a typed client

A container resource that exposes a `url` output SHALL accept `source`, `openapi` and `contract` in its binding as a service does, so `tinfra generate` discovers its contract and a test receives a typed `client`.

#### Scenario: Contract on a container

- **WHEN** a container resource exposes `url` and is bound with a contract
- **THEN** a test that needs it receives `{ url, client }` with the client typed by the contract

### Requirement: Report progress while resources start

A session SHALL accept a progress callback, and a provider SHALL be able to report what it is doing with lines of text, some marked as output of a step. A container resource built from a Dockerfile SHALL report that the build starts, each line the builder prints, and when it finishes with its duration; the three Docker engines SHALL deliver the builder's lines as they arrive. The `tinfra test` command SHALL print the steps and print the builder's lines only with `--verbose`.

#### Scenario: A build in a session

- **WHEN** a session starts a container resource that builds an image
- **THEN** the callback receives a step "Building …", the builder's lines marked as details, and a step "Built … in N s"

#### Scenario: Without a callback

- **WHEN** a session has no progress callback
- **THEN** resources start as before and nothing is printed

### Requirement: Migrate a database server on start

A relational resource that declares `migrate` SHALL run it with `DATABASE_URL`, its parts (`DATABASE_HOST`, `_PORT`, `_USER`, `_PASSWORD`, `_NAME`) and, for PostgreSQL, the libpq variables. With `migrateOn: 'start'` it SHALL also run it on the server once it is ready, and fail the resource, removing the container, if it exits non-zero.

#### Scenario: Migrate when ready

- **WHEN** a resource has `migrate` and `migrateOn: 'start'`
- **THEN** the command runs after the readiness probe and before any dependent starts

#### Scenario: Start requires a command

- **WHEN** `migrateOn: 'start'` is set without `migrate`
- **THEN** the resource is rejected when it is declared

### Requirement: Run a container on the host network

`container()` SHALL accept `network: 'host'`, which runs the container in the network namespace of the host. Nothing is published: the runtime receives no ports and `port` is the port the container listens on at `127.0.0.1`. The outputs `host`, `port`, `address` and every `expose` output, and the TCP and HTTP readiness probes, SHALL use it.

#### Scenario: Port on the host network

- **WHEN** `container({ image, network: 'host', port: 8081 })` is acquired
- **THEN** the runtime receives `network: 'host'` and `ports: []`, and the outputs are `host: '127.0.0.1'`, `port: '8081'` and `address: '127.0.0.1:8081'`

### Requirement: Reject nonsensical host network options

`container()` SHALL throw when `network` is not `host` and when `hostPort` is set with `network: 'host'`. `validateHostPorts` and every container runtime SHALL reject a `ContainerSpec` with `network: 'host'` and a non-empty `ports` before they create anything.

#### Scenario: Pinned host port on the host network

- **WHEN** `container({ image, network: 'host', port: 80, hostPort: 8080 })` is declared
- **THEN** it throws and names `hostPort`

#### Scenario: Engine receives ports on the host network

- **WHEN** a Docker or Testcontainers runtime runs a spec with `network: 'host'` and `ports: [80]`
- **THEN** it rejects with a message about the host network

### Requirement: Mount host paths

`container()` SHALL accept `binds`, keyed by host path with the container path as value; a value ending in `:ro` mounts read-only. A relative host path SHALL be resolved against the working directory, and a host path that does not exist SHALL fail the resource before the container is created.

#### Scenario: Read-only bind

- **WHEN** a container is started with `binds: { [file]: '/mnt/seed:ro' }`
- **THEN** the container reads the file at `/mnt/seed` and cannot write to it

#### Scenario: Relative host path

- **WHEN** a bind uses the host path `./proxy.conf`
- **THEN** the runtime receives that path resolved against the working directory

#### Scenario: Missing host path

- **WHEN** a bind host path does not exist
- **THEN** the resource fails with a message naming the path and no container is created

### Requirement: Back container paths with anonymous volumes

`container()` SHALL accept `volumes`, a list of container paths, each backed by an anonymous volume that every engine removes with the container.

#### Scenario: Anonymous volume

- **WHEN** a container is started with `volumes: ['/vol']` and then released
- **THEN** `/vol` is writable storage inside it and the volume no longer exists afterwards

### Requirement: Validate mount paths

Container paths in `binds` and `volumes` MUST be absolute, MUST NOT contain `:` (apart from the `:ro` suffix of a bind) and MUST NOT repeat; `container()` SHALL throw otherwise.

#### Scenario: Invalid mount

- **WHEN** a container path is relative, contains `:`, or is used by two mounts
- **THEN** `container()` throws

### Requirement: Restrict capabilities

`container()` SHALL accept `capAdd` and `capDrop`, lists of Linux capability names in upper case without the `CAP_` prefix, applied `capDrop` first. It SHALL throw for any other string. No option SHALL enable privileged mode or pass arbitrary flags to the engine.

#### Scenario: Whitelist of capabilities

- **WHEN** a container is started with `capDrop: ['ALL']` and `capAdd: ['NET_BIND_SERVICE']`
- **THEN** its effective capabilities are exactly `NET_BIND_SERVICE`

#### Scenario: Invalid name

- **WHEN** `capAdd` holds `--privileged`
- **THEN** `container()` throws

### Requirement: Bound the stop time

`container()` SHALL accept `stopTimeout`, a whole number of seconds from 0 between SIGTERM and kill, and SHALL throw for a negative or fractional value.

#### Scenario: Stop timeout

- **WHEN** a container is started with `stopTimeout: 7`
- **THEN** the engine reports a stop timeout of 7 seconds for it

#### Scenario: Invalid value

- **WHEN** `stopTimeout` is `-1`
- **THEN** `container()` throws

### Requirement: Check the host options of a container runtime

`runContainerConformance` SHALL observe `binds`, `volumes`, `capDrop`, `capAdd` and `network: 'host'` on the container a runtime starts, so that a runtime that ignores one of them fails a check instead of starting the container without it. `stopTimeout` is not observable through the runtime, which removes containers at once.

#### Scenario: Runtime ignores a read-only bind

- **WHEN** a runtime mounts a bind ending in `:ro` as writable
- **THEN** the conformance check "binds, anonymous volumes and capabilities" rejects and says the bind was writable

#### Scenario: Runtime ignores the host network

- **WHEN** a runtime runs a server in its own network namespace although the spec asks for `network: 'host'`
- **THEN** the conformance check "host network" rejects because nothing answers on the host port

### Requirement: Refuse ports on the host network in conformance

`runContainerConformance` SHALL require a runtime to reject `ports` together with `network: 'host'` and to leave no container behind. The check cannot tell a rejection before creation from a container that the runtime creates and then removes.

#### Scenario: Runtime accepts ports on the host network

- **WHEN** a runtime starts a container for `network: 'host'` with `ports: [8080]`
- **THEN** the conformance check "host network" rejects and says the ports were accepted

### Requirement: Remove the intermediate containers of a failed build

The Docker API and Testcontainers engines SHALL ask the builder to remove the intermediate containers even when a build step fails, so a failed build leaves no stopped container behind.

#### Scenario: Failed build step

- **WHEN** an image build fails in a `RUN` step on the Docker API or Testcontainers engine
- **THEN** no container created by the build remains on the daemon

### Requirement: Remove the Compose stack of a killed run

Before a process starts its first Compose stack, Tinfra SHALL start a reaper that removes the services and the default network of the stacks it watches once the process ends for any reason, including a signal that cannot be caught. One reaper SHALL serve all the stacks of the process. Every service SHALL carry the label `tinfra.owner`.

#### Scenario: A run is killed

- **WHEN** a process that holds a Compose stack watched by a reaper is killed with `kill -9`
- **THEN** within seconds no container and no network of that stack remains, without another run

#### Scenario: Two stacks start at the same time

- **WHEN** two sessions of one process start their stacks together
- **THEN** one reaper serves both

### Requirement: Use one Docker daemon for a Compose stack

Tinfra SHALL run Compose with the `DOCKER_HOST`, `DOCKER_CONTEXT` and `DOCKER_CONFIG` of the process, unless the `.env` or the options of the Compose file set them.

#### Scenario: The process selects a Docker context

- **WHEN** the process has `DOCKER_CONTEXT` set and the Compose file does not
- **THEN** the stack and its reaper start in that context

### Requirement: Start a Compose stack without a reaper

If the reaper cannot start within 60 seconds, or the stack uses another Docker daemon than the process, the stack SHALL start anyway, and Tinfra SHALL emit one warning per process that says that a killed run can leave containers behind, and why.

#### Scenario: The reaper cannot start

- **WHEN** the Docker daemon is remote or its socket cannot be mounted
- **THEN** the stack starts and the process warns once

#### Scenario: Docker hangs while the reaper starts

- **WHEN** Docker has not started the reaper after 60 seconds
- **THEN** the stack starts, the process warns once, and the reaper is removed if it starts later

#### Scenario: The stack uses another Docker daemon

- **WHEN** the `.env` of the Compose file sets a `DOCKER_HOST` that the process does not have
- **THEN** no reaper watches the wrong daemon, the stack starts and the process warns once
