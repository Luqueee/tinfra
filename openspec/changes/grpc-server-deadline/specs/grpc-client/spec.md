# Specification Delta

## ADDED Requirements

### Requirement: Expose the deadline to server handlers

The context passed to every `grpc.serve` handler SHALL expose the transport's actual call deadline as `deadline`, a number of milliseconds since the Unix epoch. When the call has no deadline, `deadline` SHALL be `Infinity`. This SHALL apply to unary, server-streaming, client-streaming and bidirectional-streaming calls without changing request metadata or cancellation behavior.

#### Scenario: Receive a finite deadline

- **WHEN** a client invokes a unary or streaming method with a deadline
- **THEN** its handler receives the actual finite transport deadline as milliseconds since the Unix epoch

#### Scenario: Receive a call without a deadline

- **WHEN** a client invokes a method without a deadline
- **THEN** its handler receives `Infinity` as the deadline

#### Scenario: Preserve call controls

- **WHEN** a handler receives request metadata or its call is cancelled
- **THEN** the context continues to expose that metadata and its signal is aborted on cancellation
