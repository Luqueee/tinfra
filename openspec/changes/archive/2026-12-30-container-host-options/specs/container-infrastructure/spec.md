## ADDED Requirements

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
