## ADDED Requirements

### Requirement: Protocol-level client factory

The library SHALL provide `grpc.client` from `tinfra` instead of `grpcJs`, preserve explicit security selection and load the optional transport only when it is needed.

#### Scenario: An HTTP-only application

- **WHEN** a caller imports the library without the gRPC peer installed
- **THEN** the HTTP client is available without loading the gRPC transport

#### Scenario: A unary client

- **WHEN** a caller creates a client with `grpc.client` and binds a unary method
- **THEN** the method retains its input, status, response and disposal semantics
