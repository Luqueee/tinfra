## ADDED Requirements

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

Releasing a `microsandbox` workspace SHALL stop and remove its microVM and confirm the removal. A microVM that exits while the workspace is held SHALL fail the workspace. A failed or cancelled start SHALL remove what it created and report every failure. Every microVM SHALL carry a name with the `tinfra-` prefix so leftovers after a crash can be found.

#### Scenario: The microVM exits

- **WHEN** the microVM stops while the workspace is held
- **THEN** the workspace reports a failure and the session releases it

#### Scenario: Starting is cancelled

- **WHEN** the session's signal aborts while the microVM is being created
- **THEN** the microVM is removed, or the error says its removal could not be confirmed and names it
