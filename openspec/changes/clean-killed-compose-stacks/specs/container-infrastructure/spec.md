## ADDED Requirements

### Requirement: Remove the Compose stack of a killed run

Before a process starts its first Compose stack, Tinfra SHALL start a reaper that removes the services and the default network of its stacks once the process ends for any reason, including a signal that cannot be caught. One reaper SHALL serve all the stacks of the process. Every service SHALL carry the label `tinfra.owner`. If the reaper cannot start, the stack SHALL start anyway, and Tinfra SHALL emit one warning per process that says that a killed run can leave containers behind, and why.

#### Scenario: A run is killed

- **WHEN** a process that holds a Compose stack is killed with `kill -9`
- **THEN** within seconds no container and no network of that stack remains, without another run

#### Scenario: Two stacks start at the same time

- **WHEN** two sessions of one process start their stacks together
- **THEN** one reaper serves both

#### Scenario: The reaper cannot start

- **WHEN** the Docker daemon is remote or its socket cannot be mounted
- **THEN** the stack starts and the process warns once
