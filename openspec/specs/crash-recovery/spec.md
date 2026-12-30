# crash-recovery Specification

## Purpose

Describe how Tinfra guarantees that the containers a session started do not outlive the process that owns it, even when that process is killed.

## Requirements

### Requirement: Containers do not outlive their owner

A container started by a session through the Docker engines SHALL be removed within seconds after the process that owns the session ends for any reason, including a signal that cannot be caught, without any other Tinfra run being needed. The engine SHALL register the session with a reaper before it starts the session's first container. If the reaper cannot be started the session SHALL fail naming the reason, unless the project opted out of the reaper.

#### Scenario: A run is killed

- **WHEN** a run that holds a container is killed with `kill -9`
- **THEN** the container is removed within seconds and no further run is needed

#### Scenario: A run ends normally

- **WHEN** a run ends normally
- **THEN** its containers are released as before and no container of the session remains

#### Scenario: The reaper cannot start

- **WHEN** the Docker socket cannot be mounted into the reaper
- **THEN** the session fails with a message that names the cause and the opt-out

#### Scenario: A project opts out

- **WHEN** a project registers the engine with the reaper turned off
- **THEN** sessions start without it and only the sweep at session start applies

### Requirement: Containers record who owns them

Every container a session starts SHALL carry the label `tinfra.owner` with the host, the process id and the start time of the process that owns the session, next to `tinfra.session` and `tinfra.resource`.

#### Scenario: A session starts a container

- **WHEN** a session starts a container
- **THEN** the container has a `tinfra.owner` label naming this host, this process and its start time

### Requirement: Leftovers are removed at the next session start

Before it acquires anything, a session whose container platform can list containers SHALL remove the containers whose `tinfra.owner` names this host and a process that no longer exists or whose start time differs. It SHALL NOT remove a container whose owner is alive, is on another host, cannot be determined, or that has no `tinfra.owner` label. A failure of this sweep SHALL NOT fail the session.

#### Scenario: The reaper did not run

- **WHEN** a killed run left a container because its reaper was unavailable, and another run starts afterwards
- **THEN** the second run removes the container before it starts its own

#### Scenario: Another run is in progress

- **WHEN** a session starts while another live run holds containers
- **THEN** the containers of the live run are not removed

#### Scenario: A reused process id

- **WHEN** the pid in a `tinfra.owner` label now belongs to a different process
- **THEN** the container is removed, because the start time differs

#### Scenario: The sweep cannot run

- **WHEN** listing the containers fails or the platform cannot list
- **THEN** the session starts normally

### Requirement: The sweep is available as a command

`tinfra clean` SHALL run the same sweep and report how many containers it removed.

#### Scenario: Leftovers exist

- **WHEN** a developer runs `tinfra clean` after a killed run
- **THEN** the leftover containers are removed and their number is reported

#### Scenario: Nothing is left

- **WHEN** a developer runs `tinfra clean` with no leftovers
- **THEN** it reports that there was nothing to remove

### Requirement: Stop owned service groups when the owner process disappears

On POSIX, the process group of a Tinfra-managed service SHALL be terminated if the process that owns the service dies without releasing it. Service descendants that move themselves outside the group are not owned by that group. Ordinary release SHALL still try SIGTERM before SIGKILL.

#### Scenario: An isolated test worker is killed

- **WHEN** a managed test worker is killed with `SIGKILL` after starting dependent services for an isolated database
- **THEN** its service groups terminate, the CLI reports a failed run, and the host removes the remaining database with the session

#### Scenario: A crashed test did not opt into keeping its database

- **WHEN** a worker leaves a private database of a binding without `keep: 'on-failure'`
- **THEN** the host sweeps it on release without reporting its connection URL as a kept database

### Requirement: Keep the reaper registered after startup

The reaper startup deadline SHALL limit registration only. Once acknowledged, the registration connection SHALL remain open for the owning process lifetime unless the connection itself fails. Losing that connection SHALL NOT cause an unhandled socket exception in Tinfra.

#### Scenario: An active session outlasts startup

- **WHEN** the reaper acknowledges registration and the startup deadline then expires while the owner is alive
- **THEN** the registration remains open and the startup deadline does not remove the owner's containers

#### Scenario: The owner terminates

- **WHEN** the owner terminates after successful registration
- **THEN** the connection closes and the existing crash cleanup guarantee remains in force
