## ADDED Requirements

### Requirement: Run a service on a Unix socket

A service SHALL accept `ready: { type: 'socket', path }` for a process that listens on a Unix domain socket. It SHALL be ready once a connection to `path` succeeds and SHALL expose the resolved path as its `socket` output.

#### Scenario: The socket accepts connections

- **WHEN** a service declares `ready: { type: 'socket', path }` and its process starts listening on `path`
- **THEN** the service is ready and `socket` is `path`

#### Scenario: The process exits before the socket exists

- **WHEN** the process exits before the socket accepts a connection
- **THEN** the service fails naming its exit status

### Requirement: Give a service a private directory and files

A service with socket readiness SHALL accept `files`, written before the process starts into a directory created for that run, and SHALL replace `{dir}` with that directory in `command`, `env`, file contents and the socket path. Files SHALL be readable only by their owner and a name that leaves the directory SHALL be refused. The directory SHALL be removed when the service is released and when starting it fails.

#### Scenario: A daemon with a configuration file

- **WHEN** a service declares `files: { 'host.json': … }` and a command naming `{dir}/host.json`
- **THEN** the file exists before the process starts

#### Scenario: Release removes the directory

- **WHEN** the service is released
- **THEN** its process is stopped and its private directory no longer exists

#### Scenario: Files without a socket

- **WHEN** a service declares `files` with `started`, `http` or `tcp` readiness
- **THEN** declaring it fails
