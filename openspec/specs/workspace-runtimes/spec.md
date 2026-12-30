# workspace-runtimes Specification

## Purpose

Run an HTTP service in the workspaces of a pluggable runtime through `@tinfra/workspaces`, with a shared per-session connection, readiness before the URL is published, a conformance suite for new runtimes and a bundled Nestlet runtime. Evidence: `packages/workspaces/README.md`, `packages/workspaces/test/` and `examples/oci-workspace-http/`.

## Requirements

### Requirement: Host HTTP services in the workspaces of a runtime

`@tinfra/workspaces` SHALL expose a runtime port and `workspaces(runtime)`, whose factory declares an owned resource that runs one HTTP service in a workspace and exposes its `url` output. The runtime SHALL be passed as a value, so a runtime outside this repository can be added without changing Tinfra. The public API SHALL be Promise-based and SHALL NOT expose Effect types.

#### Scenario: Reuse the same binding with another runtime

- **WHEN** a project binds a service to `workspaces(runtime)(spec)` for two different runtimes
- **THEN** dependents and tests use the same `url` binding and client contract without access to runtime handles

#### Scenario: Do not start infrastructure during planning

- **WHEN** Tinfra loads or plans a project but does not acquire the resource
- **THEN** no connection or workspace is opened

### Requirement: Share one connection per session and release it last

Tinfra SHALL open one runtime connection per session when its first workspace is acquired, share it between that session's workspaces, and close it after the last workspace is released. Different sessions SHALL NOT share a connection. When acquisition, release or close fails, Tinfra SHALL attempt the remaining cleanup and SHALL report every failure.

#### Scenario: Parallel sessions are independent

- **WHEN** two sessions start the same specification and release only the first
- **THEN** each has its own connection and endpoint, and the second remains usable

#### Scenario: Cleanup fails after a primary failure

- **WHEN** acquisition fails and closing the connection also fails
- **THEN** the thrown error carries both failures

### Requirement: Publish the URL only after the application answers

A workspace SHALL publish `url` only after the runtime's endpoint answers the configured readiness path with a 2xx status, without following redirects, within the configured timeout. A workspace failure, cancellation or invalid endpoint SHALL fail the resource without publishing `url`.

#### Scenario: Application is not listening yet

- **WHEN** the runtime reports an endpoint before the readiness path answers 2xx
- **THEN** `url` stays empty and dependents wait

#### Scenario: The workspace exits while waiting

- **WHEN** the workspace fails before the readiness path answers
- **THEN** the resource fails with that failure and the session releases it

### Requirement: Accept a runtime through a conformance suite

Tinfra SHALL export `runWorkspaceRuntimeConformance`. A runtime SHALL be accepted when it passes: an endpoint that Tinfra accepts and confirmed release, distinct endpoints for concurrent workspaces, rejection of a cancelled acquisition, and idempotent connection close.

#### Scenario: A runtime violates the port

- **WHEN** concurrent workspaces of one connection report the same endpoint, or an endpoint Tinfra would refuse
- **THEN** the suite reports a failing check

### Requirement: Provide a Nestlet runtime

`@tinfra/workspaces` SHALL export `nestlet(source)`, a runtime that delegates host ownership, protocol and machine lifecycle to `nestlet`, one machine with NAT and a forwarded port per workspace. The `nestlet` package SHALL be an optional peer loaded only when a workspace starts; a missing package SHALL fail with an actionable message. The runtime SHALL NOT fall back to Docker or a local process.

#### Scenario: Client is not installed

- **WHEN** a Nestlet workspace is acquired without `nestlet`
- **THEN** acquisition fails naming the missing optional dependency

#### Scenario: Describe the host with a JSON file

- **WHEN** `nestlet` receives the path of a JSON file with the host's `executable`, `assets`, `backend`, `images` and `system`
- **THEN** the file is read when the first workspace starts, not when the project loads, and a JSON file that is not a host description fails with its path

#### Scenario: Host lacks a capability

- **WHEN** a workspace is acquired on a host that does not offer `nat` or `tcp_forward`
- **THEN** acquisition fails with a `NestletCapabilityError` naming the missing capability, and no machine is started

### Requirement: Accept only endpoints that are safe to probe

A workspace endpoint SHALL be an origin with an `https:` scheme for any host, or an `http:` scheme for a loopback address (`127.0.0.1` or `[::1]`), and SHALL carry no path other than `/`, query, fragment or credentials. An invalid endpoint SHALL fail the resource with an error that does not include the URL.

#### Scenario: Reach a remote workspace over HTTPS

- **WHEN** the runtime reports `https://sandbox.example.dev`
- **THEN** Tinfra probes `https://sandbox.example.dev` plus the readiness path and publishes `https://sandbox.example.dev` as `url`

#### Scenario: Refuse an endpoint it should not probe

- **WHEN** the runtime reports plain `http:` for a non-loopback host, credentials, a path, a query or an unparsable value
- **THEN** the resource fails with `Workspace returned an invalid endpoint`, nothing is requested and `url` stays empty

### Requirement: Run workspaces whose death the runtime cannot report

A runtime MAY omit `failed` from a workspace instance. Tinfra SHALL then publish `url` after readiness as usual and SHALL NOT expose a `failed` signal for that resource.

#### Scenario: No failure signal

- **WHEN** a workspace instance has no `failed` promise
- **THEN** the resource still becomes ready and releases normally

### Requirement: Provide a Docker runtime for a host reached over SSH

`@tinfra/workspaces` SHALL export `sshDocker(host, options?)`, a runtime that starts each workspace as a container on the Docker engine of an SSH host and publishes its port on the host's loopback. It SHALL forward that port to a free local loopback port through an SSH tunnel and report `http://127.0.0.1:<local port>` as the endpoint. It SHALL use only the `ssh` command with the user's SSH configuration, SHALL NOT store credentials, and SHALL NOT expose anything on the network.

#### Scenario: Reach a container on the host

- **WHEN** a workspace is acquired and released
- **THEN** a container labelled `tinfra.workspace=ssh-docker` runs on the host while it is held, the endpoint answers through a loopback tunnel, and afterwards neither the tunnel nor the container remains

### Requirement: Clean up SSH Docker workspaces and keep commands out of errors

Releasing a workspace of `sshDocker` SHALL close its tunnel and remove its container. A tunnel that ends while the workspace is held SHALL fail the workspace. A failed start SHALL remove what it created and report every failure. An SSH failure SHALL NOT include the command that was run, whose arguments may carry secrets.

#### Scenario: The tunnel ends

- **WHEN** the SSH tunnel ends while the workspace is held
- **THEN** the workspace reports a failure and the session releases it

#### Scenario: Starting fails and cleanup fails

- **WHEN** the container starts but its port cannot be read, and removing the container also fails
- **THEN** the thrown error carries both failures and names the container

#### Scenario: A host that ssh would read as an option

- **WHEN** the host is empty or starts with `-`
- **THEN** creating the runtime fails before any command runs

### Requirement: Provide a local microVM runtime

`@tinfra/workspaces` SHALL export `microsandbox(options?)`, a runtime that starts each workspace as a Microsandbox microVM on this machine from an existing OCI image, with the spec `{ image, port, command?, env?, cpus?, memoryMiB? }`. It SHALL map the guest `port` to a free host loopback port at creation and report `http://127.0.0.1:<host port>`. It SHALL NOT fall back to Docker or a local process.

#### Scenario: Reach a service in a microVM

- **WHEN** a workspace is acquired from an image whose command serves HTTP on the guest `port`, and later released
- **THEN** the endpoint answers on host loopback while it is held, and afterwards no microVM created for it remains

### Requirement: Load the Microsandbox SDK only when a workspace starts

The `microsandbox` SDK SHALL be an optional peer loaded only when a workspace starts. A missing SDK, or a host without the virtualization it needs, SHALL fail acquisition with an actionable message.

#### Scenario: The SDK is not installed

- **WHEN** a Microsandbox workspace is acquired without the `microsandbox` package
- **THEN** acquisition fails naming the missing optional dependency, and loading or planning the project never loads the SDK

#### Scenario: The host cannot run microVMs

- **WHEN** the SDK reports that hardware virtualization is unavailable
- **THEN** acquisition fails with that reason and no workspace is reported

### Requirement: Clean up Microsandbox workspaces

Releasing a `microsandbox` workspace SHALL stop and remove its microVM and confirm the removal. A microVM that stops, or whose service exits, while the workspace is held SHALL fail the workspace. A failed or cancelled start SHALL remove what it created and report every failure. Every microVM SHALL carry a name with the `tinfra-` prefix so leftovers after a crash can be found.

#### Scenario: The microVM exits

- **WHEN** the microVM stops while the workspace is held
- **THEN** the workspace reports a failure and the session releases it

#### Scenario: The service exits

- **WHEN** the command the microVM runs ends while the workspace is held and the microVM keeps running
- **THEN** the workspace reports a failure and the session releases it

#### Scenario: Starting is cancelled

- **WHEN** the session's signal aborts while the microVM is being created
- **THEN** the microVM is removed, or the error says its removal could not be confirmed and names it
