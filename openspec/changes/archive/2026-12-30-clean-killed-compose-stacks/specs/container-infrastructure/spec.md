## ADDED Requirements

### Requirement: Remove the Compose stack of a killed run

Before a process starts its first Compose stack, Tinfra SHALL start a reaper that removes the services and the default network of its stacks once the process ends for any reason, including a signal that cannot be caught. One reaper SHALL serve all the stacks of the process. Every service SHALL carry the label `tinfra.owner`.

#### Scenario: A run is killed

- **WHEN** a process that holds a Compose stack is killed with `kill -9`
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
