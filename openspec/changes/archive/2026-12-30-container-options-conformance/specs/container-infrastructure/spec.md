## ADDED Requirements

### Requirement: Check the host options of a container runtime

`runContainerConformance` SHALL observe `binds`, `volumes`, `capDrop`, `capAdd` and `network: 'host'` on the container a runtime starts, so that a runtime that ignores one of them fails a check instead of starting the container without it. `stopTimeout` is not observable through the runtime, which removes containers at once.

#### Scenario: Runtime ignores a read-only bind

- **WHEN** a runtime mounts a bind ending in `:ro` as writable
- **THEN** the conformance check "binds, anonymous volumes and capabilities" rejects and says the bind was writable

#### Scenario: Runtime ignores the host network

- **WHEN** a runtime runs a server in its own network namespace although the spec asks for `network: 'host'`
- **THEN** the conformance check "host network" rejects because nothing answers on the host port

### Requirement: Refuse ports on the host network in conformance

`runContainerConformance` SHALL require a runtime to refuse `ports` together with `network: 'host'` before it creates a container.

#### Scenario: Runtime accepts ports on the host network

- **WHEN** a runtime starts a container for `network: 'host'` with `ports: [8080]`
- **THEN** the conformance check "host network" rejects and says the ports were accepted

### Requirement: Remove the intermediate containers of a failed build

The Docker API and Testcontainers engines SHALL ask the builder to remove the intermediate containers even when a build step fails, as the Docker CLI engine's builder already does, so a failed build leaves no stopped container behind.

#### Scenario: Failed build step

- **WHEN** an image build fails in a `RUN` step on the Docker API or Testcontainers engine
- **THEN** no container created by the build remains on the daemon
