## ADDED Requirements

### Requirement: One library entry for non-runner capabilities

`tinfra` SHALL expose all library capabilities from its root, including `http.client` and `grpc.client`. Only `tinfra/vitest` and `tinfra/node-test` SHALL remain as package subpaths. Importing the root SHALL NOT require either runner or the optional gRPC transport. The CLI, Kit and workspace adapters remain separate packages.

#### Scenario: Consumers import a mixed environment

- **WHEN** a project imports `tinfra`, `service`, `http`, `grpc`, `docker`, `postgres` and `playwright` from `tinfra`
- **THEN** the imports resolve together without loading optional runners or opening resources

#### Scenario: A generated client uses the public entry

- **WHEN** Tinfra emits a client or a web model registry
- **THEN** its Tinfra imports and module augmentations target `tinfra`, not a removed capability subpath
