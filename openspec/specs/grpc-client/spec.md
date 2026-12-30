# grpc-client Specification

## Purpose

Invoke unary gRPC services through Tinfra without requiring a Tinfra SDK in the service. ADR 0005 and the protocol-fidelity requirements of TINFRA-SPECIFICATION §6 apply.

## Requirements

### Requirement: Execute unary gRPC methods

The gRPC client SHALL invoke unary methods using the method's fully qualified identity and Protobuf message codecs, expose typed requests and responses, and preserve gRPC status independently of application-level response fields.

#### Scenario: Call an existing unary service

- **WHEN** a caller invokes a supported unary method with a valid request against a compatible service
- **THEN** the client sends the Protobuf request and returns its decoded typed response

#### Scenario: Business rejection is not a transport failure

- **WHEN** a server returns gRPC OK with an application-level rejection in its response message
- **THEN** the client exposes that response without converting the rejection into a gRPC transport error

#### Scenario: Server returns a gRPC failure

- **WHEN** a server completes a call with a non-OK gRPC status
- **THEN** the caller can inspect the status code and details rather than receiving an application-level success

### Requirement: Expose RPC evidence and controls

The client SHALL provide a success-oriented call and a documented result or raw path that preserves gRPC status, response metadata, trailers, and available response data or decode failure. Calls SHALL accept request metadata, deadline and cancellation, and SHALL NOT silently retry non-idempotent operations.

#### Scenario: Inspect a failed exchange

- **WHEN** a unary call fails with a gRPC status and trailers
- **THEN** the result or raw path exposes the status and received trailers without discarding them

#### Scenario: Cancel or expire a call

- **WHEN** a caller cancels an in-flight call or its deadline expires
- **THEN** the client cancels the underlying RPC and reports the appropriate terminal outcome

### Requirement: Secure channel configuration and lifetime

The client SHALL support TLS and explicitly configured credentials, keep secrets out of diagnostics, and require explicit configuration for insecure transport. A client bound to a Tinfra scope SHALL close its channel on scope completion, failure or cancellation, before its dependent service is released.

#### Scenario: Dispose a scoped client

- **WHEN** a test scope ends after creating a client
- **THEN** its channel is closed and the dependent service is subsequently released

#### Scenario: Use local insecure transport

- **WHEN** a caller explicitly selects insecure transport for a loopback service
- **THEN** the client can communicate without TLS and does not infer that configuration from an omitted security setting

### Requirement: Explicit local Unix socket transport

A Tinfra unary gRPC client SHALL accept an explicitly selected local Unix socket with an absolute path. It SHALL preserve the existing typed unary calls, deadlines, cancellation, status and channel disposal behavior. It SHALL NOT treat a socket as a TCP origin, fall back to TCP or weaken validation for HTTP(S) origins.

#### Scenario: Call a local service by socket

- **WHEN** a caller selects an absolute Unix socket path and invokes a unary method on the local server
- **THEN** the request uses that socket and reports the decoded response or the gRPC status through the existing call contract

#### Scenario: Reject an invalid local target without fallback

- **WHEN** a caller supplies a relative socket path, combines the socket with a TCP origin or TLS options, or runs on an unsupported platform
- **THEN** the client rejects the configuration without connecting to a TCP target

#### Scenario: Cancel a local request

- **WHEN** the caller aborts a pending unary call over the socket
- **THEN** the call reports cancellation and the client does not retry the operation

### Requirement: Call streaming methods

The gRPC client SHALL bind server-streaming, client-streaming and bidirectional-streaming methods with the same typed messages, metadata, deadline and `AbortSignal` as unary calls, and return a handle that sends, iterates or finishes the call and exposes its final status through `done`.

#### Scenario: Read a server stream

- **WHEN** a caller opens a server-streaming call and iterates it
- **THEN** it receives each message in order, iteration ends when the server ends, and `done` reports the final status

#### Scenario: Send a client stream

- **WHEN** a caller sends messages on a client-streaming call and calls `finish()`
- **THEN** the call is half-closed and `finish()` resolves with the single response, or throws `StreamCallError` with the server's status

#### Scenario: Exchange messages on a bidirectional call

- **WHEN** a caller sends messages, iterates the replies and calls `end()`
- **THEN** replies arrive while sending continues and iteration ends when the server ends the call

#### Scenario: Fail with a status

- **WHEN** the server ends a stream with a status other than OK
- **THEN** iteration or `finish()` throws `StreamCallError` carrying that status and its trailers

### Requirement: Absorb the cancellation the caller asked for

A stream SHALL end quietly, with the status `CANCELLED` in `done`, when the caller cancels it, aborts its signal or disposes it, and no late transport error SHALL surface as an unhandled rejection or uncaught exception. A send after the call ended SHALL be rejected, and an expired deadline SHALL end the stream with `DEADLINE_EXCEEDED`.

#### Scenario: Cancel while reading

- **WHEN** a caller cancels a stream while iterating it
- **THEN** iteration ends without an error and `done` reports `CANCELLED`

#### Scenario: Cancel a call nobody reads

- **WHEN** a streaming call is cancelled before anything reads its response
- **THEN** no unhandled error is raised

### Requirement: Serve a contract inside a test

`grpc.serve(handlers)` SHALL start a gRPC server on loopback without TLS that answers each handled method through its handler, records every call with its metadata and final status, answers `UNIMPLEMENTED` to the other methods of the same services, and stops when closed or disposed. A handler SHALL fail a call by throwing `GrpcStatusError`; any other error SHALL end it with `INTERNAL`.

#### Scenario: Answer every kind of method

- **WHEN** handlers exist for unary, server, client and bidirectional streaming methods
- **THEN** `grpc.client` calls receive the handler replies and the calls are recorded as OK

#### Scenario: A handler fails

- **WHEN** a handler throws `GrpcStatusError(5, "no such bot")`, or any other error
- **THEN** the client sees status 5 with that message, or `INTERNAL` with the error message

#### Scenario: A method without handler

- **WHEN** the client calls a method of a served service that has no handler
- **THEN** it receives `UNIMPLEMENTED` and the call is recorded with `handled: false`

#### Scenario: The client cancels

- **WHEN** the client cancels a call
- **THEN** the signal of the handler's call context aborts

### Requirement: Find and type a method of a runtime registry

`grpc.unary`, `grpc.serverStream`, `grpc.clientStream` and `grpc.bidiStream` SHALL find the method named `package.Service/Method` in a registry, require it to be of that kind, and return it typed with the request and reply shapes the caller declares.

#### Scenario: Use the typed method

- **WHEN** a unary method is found with declared shapes
- **THEN** `client.bind` and `grpc.handle` accept and return those shapes without casts

#### Scenario: A wrong name or kind

- **WHEN** the name lacks `/`, the service or method does not exist, or the kind differs
- **THEN** the call throws naming the problem and, for a kind mismatch, the actual and the requested kind

### Requirement: Protocol-level client factory

The library SHALL provide `grpc.client` from `tinfra`, preserve explicit security selection and load the optional transport only when it is needed.

#### Scenario: An HTTP-only application

- **WHEN** a caller imports the library without the gRPC peer installed
- **THEN** the HTTP client is available without loading the gRPC transport

#### Scenario: A unary client

- **WHEN** a caller creates a client with `grpc.client` and binds a unary method
- **THEN** the method retains its input, status, response and disposal semantics

### Requirement: Expose the deadline to server handlers

The context passed to every `grpc.serve` handler SHALL expose the transport's actual call deadline as `deadline`, a number of milliseconds since the Unix epoch. When the call has no deadline, `deadline` SHALL be `Infinity`. This SHALL apply to unary, server-streaming, client-streaming and bidirectional-streaming calls without changing request metadata or cancellation behavior. The `CallContext` type declares `deadline` optional, so that code can build a context without it.

#### Scenario: Receive a finite deadline

- **WHEN** a client invokes a unary or streaming method with a deadline
- **THEN** its handler receives the actual finite transport deadline as milliseconds since the Unix epoch

#### Scenario: Receive a call without a deadline

- **WHEN** a client invokes a method without a deadline
- **THEN** its handler receives `Infinity` as the deadline

#### Scenario: Preserve call controls

- **WHEN** a handler receives request metadata or its call is cancelled
- **THEN** the context continues to expose that metadata and its signal is aborted on cancellation
