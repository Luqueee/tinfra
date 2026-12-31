# Proposed 1.0 delta: descriptor-driven gRPC ([D05–D06](../../plan.md), ADR 0019)

## MODIFIED Requirements

### Requirement: Expose RPC evidence and controls

Each proposed unary operation SHALL expose `call(input, options?)` for a decoded success and `result(input, options?)` for typed terminal evidence. Evidence SHALL preserve status, headers, trailers and available response data or decode failure. Calls SHALL accept metadata, `timeoutMs` and `signal`, preserve gRPC deadline semantics and never silently retry a non-idempotent operation. Application fields named `status` or `grpcStatus` SHALL NOT replace the protocol status.

#### Scenario: Inspect a failed exchange

- **WHEN** a service returns a non-OK status with trailers and possibly response bytes
- **THEN** `result` retains the status and trailers, any decodable data or decoding failure, and `call` rejects with the RPC error rather than returning success

#### Scenario: Cancel or expire a call

- **WHEN** a request is cancelled locally or its deadline expires
- **THEN** the underlying RPC stops, the terminal outcome distinguishes cancellation from deadline expiry and neither is recorded as a successful business response

### Requirement: Protocol-level client factory

The library SHALL provide `grpc.client` from `tinfra/protocols`, preserve explicit security selection and load the optional transport only when it is needed.

#### Scenario: An HTTP-only application

- **WHEN** a caller imports the library without the gRPC peer installed
- **THEN** the HTTP client is available without loading the gRPC transport

#### Scenario: A unary client

- **WHEN** a caller creates a client with `grpc.client` and binds a unary method
- **THEN** the method retains its input, status, response and disposal semantics

### Requirement: Absorb the cancellation the caller asked for

A caller's `cancel()`, signal abort, disposal or early exit from iteration SHALL cancel the call. Iteration then ends quietly, `done` reports `CANCELLED` and no late error is left unhandled; `finish` still rejects, as there is no reply. A `CANCELLED` received before the caller cancelled, or an expired deadline, is not the caller's: reading SHALL throw `StreamCallError`. A send after the call ended SHALL be rejected.

#### Scenario: Cancel while reading

- **WHEN** a caller cancels a stream while iterating it
- **THEN** iteration ends without an error and `done` reports `CANCELLED`

#### Scenario: Cancel a call nobody reads

- **WHEN** a streaming call is cancelled before anything reads its response
- **THEN** no unhandled error is raised

#### Scenario: Leave the loop early

- **WHEN** a caller breaks out of `for await` before the server ends
- **THEN** the server sees the cancellation and `done` reports `CANCELLED`

#### Scenario: The server cancels

- **WHEN** the server ends the stream with `CANCELLED` and the caller had cancelled nothing
- **THEN** reading throws `StreamCallError`, also if the caller calls `cancel()` afterwards

#### Scenario: The deadline expires

- **WHEN** the deadline of the call expires while it is read
- **THEN** reading throws `StreamCallError` with `DEADLINE_EXCEEDED`

### Requirement: Serve a contract inside a test

`grpc.serve(handlers)` SHALL start a gRPC server on loopback without TLS that answers each handled method through its handler, records every call with its metadata and final status, answers `UNIMPLEMENTED` to the other methods of the same services, and stops when closed or disposed. A handler SHALL fail a call by throwing `GrpcStatusError`; any other error SHALL end it with `INTERNAL`.

#### Scenario: Answer every kind of method

- **WHEN** handlers exist for unary, server, client and bidirectional streaming methods
- **THEN** `grpc.client` calls receive the handler replies and the calls are recorded as OK

#### Scenario: A handler fails

- **WHEN** a handler throws `GrpcStatusError(5, "no such bot")`, or any other error
- **THEN** the client sees status 5 with that message, or `INTERNAL` with the error message

#### Scenario: Read the status of a handler error

- **WHEN** code catches `GrpcStatusError(5, "no such bot")`
- **THEN** `status.code` is 5 and `status.message` is the message, as in `StreamCallError`, while `code` is `grpc_status`

#### Scenario: A method without handler

- **WHEN** the client calls a method of a served service that has no handler
- **THEN** it receives `UNIMPLEMENTED` and the call is recorded with `handled: false`

#### Scenario: The client cancels

- **WHEN** the client cancels a call
- **THEN** the signal of the handler's call context aborts

## ADDED Requirements

### Requirement: Bind one or more services by descriptor

The `grpc` protocol API SHALL accept a service descriptor through `grpc.client` or `grpc.bind` without a second contract language. Single-service operations SHALL appear by local method name. An explicit local alias map MAY group multiple services on one channel without changing their fully qualified identities. Security and endpoint configuration SHALL remain explicit. Neither generation nor a project SHALL be required for a descriptor a user already has.

#### Scenario: The same operation inside and outside a project

- **WHEN** a client is created directly with `service: Tree` or through a resource using `grpc.bind(Tree, options)`
- **THEN** `get.call` and `get.result` infer input and output from `Tree`, `watch.open` exposes its declared stream, and neither unary `open` nor streaming `call` type-checks

#### Scenario: Plan a generated service before descriptors are emitted

- **WHEN** a managed service is declared from a local descriptor set without its generated modules on disk
- **THEN** planning does not import those modules, and after generation a worker binds the correct typed service with its configured security without altering the project declaration

#### Scenario: Two services have a method with the same local name

- **WHEN** services are explicitly grouped under `users` and `billing` with a shared endpoint and security settings
- **THEN** each alias selects the correct method, codec and wire identity; ending one test's use does not close a channel still owned by a wider scope

#### Scenario: Resolve a method dynamically

- **WHEN** an advanced caller uses a runtime registry and a declared generic message shape
- **THEN** lookup still checks the qualified name and method kind; the API does not claim that a caller-supplied type proves compatibility with the wire descriptor

### Requirement: Record who ended a call

The evidence of unary and stream calls SHALL record whether the caller's signal cancelled the call or its own deadline ran out, without changing the status code. No reader SHALL need the status text or the trailers to find out. The evidence SHALL NOT claim how a connection failed: a refused, unresolved or lost connection has only the status that the transport gives.

#### Scenario: The caller and the server both say CANCELLED

- **WHEN** one call is cancelled by its signal and another by the server
- **THEN** only the first is recorded as cancelled by the caller

#### Scenario: A server is forced to shut down

- **WHEN** the client sees `CANCELLED` on one runtime and `UNAVAILABLE` on another
- **THEN** neither is recorded as the caller's, and a check reads both as a crash

### Requirement: Report only the trailers that arrived

The evidence and the errors of unary and stream calls SHALL carry as trailers only what the client received. A status that the client made itself SHALL have none, and Tinfra SHALL NOT add any. This is how a reader tells a server's quota from a reply over the client's limit.

#### Scenario: A large reply and a quota

- **WHEN** one reply exceeds the client's limit after the server did the work, and another call is refused by the server before any headers
- **THEN** both report `RESOURCE_EXHAUSTED` and only the second has trailers, on Node and Bun

### Requirement: Import the error of a failed stream

`tinfra/protocols` SHALL export `StreamCallError` next to `UnaryCallError`. Reading a stream that ends with a status other than OK, which the caller did not cause, SHALL throw it, carrying the status and trailers. `done` SHALL still resolve with that status.

#### Scenario: Catch a failed stream

- **WHEN** a caller iterates a stream that the server ends with `PERMISSION_DENIED`
- **THEN** the error is an instance of the imported `StreamCallError`, with that code and the trailers

### Requirement: Assert a terminal code without inventing a response

Unary results and resolved stream `done` evidence SHALL provide synchronous `expectCode(code)` with named gRPC status constants, returning the narrowed evidence or throwing an operation-specific diagnostic with expected and received codes. A successful unary assertion SHALL require a correctly decoded message. A non-OK assertion SHALL NOT imply a message type that the protocol does not guarantee.

#### Scenario: Missing data on OK

- **WHEN** the unary status is OK but the body is absent or invalid
- **THEN** `expectCode(grpc.status.OK)` rejects the assertion rather than certifying a typed `data` value; a valid OK message narrows to non-optional data

#### Scenario: Trailers without a response message

- **WHEN** a unary call ends with NOT_FOUND and trailers but no payload
- **THEN** the matching assertion preserves the trailers and code, and accessing `data` as if success were certain fails type checking

#### Scenario: Inspect stream completion

- **WHEN** a read stream completes or is cancelled, a client stream is finished or a bidirectional stream is half-closed
- **THEN** `done` still settles with terminal status and trailers and can be asserted without fabricating a message; `finish`, `end`, `send`, iteration and `cancel` remain available only in their applicable modes

#### Scenario: Dispose one attempt while streaming

- **WHEN** a test ends with an unread managed stream while another test shares the transport
- **THEN** cancellation of the first stream remains quiet in iteration, the caller can inspect CANCELLED on `done`, and no late error or forced channel close disrupts the other test
