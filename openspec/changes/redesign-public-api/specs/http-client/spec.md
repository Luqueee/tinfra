# Proposed 1.0 delta: operation-first HTTP ([D05–D06](../../plan.md), ADRs 0003, 0006)

## MODIFIED Requirements

### Requirement: Raw and manual clients

The `http` protocol API SHALL support independent raw clients and manual Standard Schema contracts without generation, a runner or a project. Manual operations SHALL use structured `input` locations and a `responses` map keyed by status, not flat legacy `params` or singular `response`. The schema input type SHALL describe what authors supply and its transformed output what is serialized or returned.

#### Scenario: Make a raw request

- **WHEN** a caller supplies only a base URL and calls `get('/health')`
- **THEN** the promise resolves to the Fetch `Response` without requiring an operation declaration

#### Scenario: Define a manual operation

- **WHEN** `http.define` receives a method, path, input schemas and responses for 200 and 404
- **THEN** the operation name and status literals survive inference, arguments are typed by location, and the operation runs without a generator or framework source

#### Scenario: Use a raw client

- **WHEN** the caller uses `get` or `request(path, init)` without a contract and supplies a custom fetch implementation
- **THEN** the client uses that implementation and returns the unvalidated response even for unsuccessful statuses

#### Scenario: Use optional input

- **WHEN** all input locations accept `undefined`
- **THEN** the caller can omit input or pass `undefined` before options; a required path, query, header or body location cannot be omitted or flattened

### Requirement: Contract execution and results

Each typed HTTP operation SHALL be a non-callable object. `call` returns validated success data, `result` a discriminated `status`, `ok`, `data` and HTTP evidence, and `exchange` validation evidence. Each SHALL send at most one request, never retry implicitly, and reject on transport failure or cancellation. GET, POST, PUT, PATCH and DELETE remain supported; GET bodies remain invalid.

#### Scenario: Inspect a declared failure

- **WHEN** the response is a declared, valid 404
- **THEN** `result` resolves with the 404 data and `ok: false`, whereas `call` throws `HttpStatusError` with the available response evidence

#### Scenario: Exercise negative request validation

- **WHEN** a caller deliberately passes invalid input with `validateRequest: false` to `exchange`
- **THEN** request schema validation and transforms are skipped, wire safety remains enforced, and the request-validation evidence records the skip
- **AND** neither `call` nor `result` accepts this bypass

#### Scenario: Decode a declared JSON response

- **WHEN** the declared response contains JSON
- **THEN** its media type must be suitable for JSON and its decoded data must validate against the schema for that status

#### Scenario: Encounter an undeclared status or invalid response

- **WHEN** the status is undeclared, the media type is wrong, JSON is malformed, a declared-empty body is nonempty or validation fails
- **THEN** `call` and `result` reject with the appropriate status, parse or validation error and `exchange` exposes the response and response-validation failure instead of claiming typed data

#### Scenario: Inspect a raw exchange

- **WHEN** an operation runs through `exchange`
- **THEN** it preserves the Fetch response, bounded available body text and independent request and response validation evidence, without promising an unread body or issuing a second request

#### Scenario: Apply schema transformations

- **WHEN** a schema asynchronously transforms an input or a decoded response
- **THEN** its output is serialized or returned respectively, without assuming that transformations are reversible

#### Scenario: Receive an empty declared response

- **WHEN** a status such as 204 declares `undefined`
- **THEN** empty content produces `undefined`, distinct from JSON `null`, and nonempty content fails validation

## ADDED Requirements

### Requirement: Restrict deliberate invalid input to diagnostic exchanges

`call`, `result` and ordinary `exchange` SHALL preserve schema input types and required, optional or absent input arity. Only `exchange` on a declared structured input SHALL offer a second argument tuple with relaxed location values and mandatory literal `validateRequest: false`. This bypass SHALL NOT disable wire safety or response validation, nor be honored by either typed success or status path.

#### Scenario: An invalid request reaches the service only by explicit opt-in

- **WHEN** a test sends a string instead of numeric `body.totalCents` with a valid idempotency header and literal `validateRequest: false` through `exchange`
- **THEN** the service receives the invalid JSON value, the evidence reports skipped request validation and the response is still validated
- **AND** the same input without the flag or with a widened boolean is a type error, as is passing the bypass to `call` or `result` even through an options variable containing `signal`

#### Scenario: Preserve argument positions

- **WHEN** an operation requires input, another has only optional locations, and a third declares no input
- **THEN** required input cannot be omitted, optional input may be omitted or supplied as `undefined` before options, and the input-free operation takes only ordinary options, not a bypass or an invented payload

#### Scenario: Reject invalid wire data even in bypass mode

- **WHEN** an exchange supplies a location not declared by the operation, an unsafe path segment or a non-serializable number
- **THEN** the client rejects it before sending, even if request schema validation was explicitly disabled

### Requirement: Preserve operation names and contract composition

`http.merge` SHALL combine executable manual and generated contracts while preserving each key and the full operation-specific type. It SHALL reject duplicate IDs before I/O, statically when known and at runtime for dynamic input. `http.client({ baseUrl, contract })` and a managed `http.bind(contract)` SHALL expose the same operation objects. No protocol helper or callable `then` SHALL obscure an operation.

#### Scenario: Merge sources and call an operation named like a helper

- **WHEN** a client merges non-overlapping manual and generated operations named `get`, `result`, `raw`, `request`, `transport` or `then`
- **THEN** each is accessible by its own name with its own inputs and status map; awaiting the client does not invoke `then` and `client.get.call(input)` is not a request by path

#### Scenario: The same operation ID appears twice

- **WHEN** two inputs contain `createOrder`, even with identical definitions
- **THEN** composition names the conflict and never silently replaces either operation

### Requirement: Assert a declared HTTP status on an existing result

`result.expectStatus(code)` SHALL synchronously return the complete result narrowed to the requested declared status, or throw a redacted diagnostic identifying the operation, route template, expected and actual status. It SHALL NOT require a second request, type assertion, explicit variable annotation or runner-specific matcher.

#### Scenario: Narrow without an if statement

- **WHEN** an operation declares `200: User` and `404: NotFound`
- **THEN** `r.expectStatus(404).data` is `NotFound` and the response evidence is available, while an undeclared 403 and reading a User-only field on the 404 branch fail type checking

#### Scenario: The effective status differs

- **WHEN** a response is 200 and the test expects the also-declared 404
- **THEN** the failure identifies both statuses and does not print resolved credentials, headers, query strings or bodies

### Requirement: Use the same HTTP transport with and without a contract

`http.transport(client)` SHALL expose the configured raw HTTP interface without adding a reserved property to the typed client. `request` SHALL allow arbitrary payloads, including malformed JSON, without contract transforms, but retain the base URL, configured headers, credential containment, custom fetch, fault routing, instrumentation and effective cancellation. Per-call `signal` and `timeoutMs` SHALL apply to typed and raw operations. A scoped view SHALL NOT outlive its owner.

#### Scenario: Send invalid JSON through a managed client

- **WHEN** a test sends a valid `Idempotency-Key` and JSON content type but a syntactically invalid JSON body through the bound transport
- **THEN** the actual service receives the invalid bytes, not a local schema failure, and the test can inspect the raw response without confusing it with the rejection for a missing key

#### Scenario: Prevent a transport escape

- **WHEN** a raw request attempts to change origin or follow a credential-bearing redirect, or supplies its own signal during an aborted test
- **THEN** the same protection as the configured client applies; neither credentials nor a live call escape the intended scope
