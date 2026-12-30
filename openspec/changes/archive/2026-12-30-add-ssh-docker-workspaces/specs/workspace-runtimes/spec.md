## ADDED Requirements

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
