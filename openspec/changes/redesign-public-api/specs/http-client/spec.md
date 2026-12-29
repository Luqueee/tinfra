# Proposed 1.0 delta: operation-first HTTP ([D05–D06, D20–D21](../../plan.md), ADRs 0003, 0006)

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

### Requirement: Decode an observed exchange without executing the operation

A [web observer](../web-driver/spec.md) SHALL reuse the same executable operation descriptor, status map, content-type and empty-body rules, numeric safety, JSON parsing, Standard Schema validation and `expectStatus` narrowing as a direct typed result. It SHALL NOT call a client method, fabricate a Fetch `Response`, refetch a resource or require the browser to adopt a Tinfra transport.

#### Scenario: An observed success or declared refusal

- **WHEN** a browser exchange matches the manual or generated purchase operation declaring 201 and 409
- **THEN** `result.expectStatus(201).data` exposes the validated order and `result.expectStatus(409).data` exposes only the error branch, with `ok` based on the effective status; a mismatched assertion fails without sending traffic
- **AND** an undeclared status, malformed JSON, unsafe number, wrong media type, nonempty declared-empty body or schema issue rejects rather than producing typed data

#### Scenario: Validate the request that was actually sent

- **WHEN** a test requests validation of the observed JSON body against an explicit wire-compatible schema
- **THEN** the request exposes that schema's inferred output, including asynchronous transforms; malformed input fails even if the server responds successfully
- **AND** a client-side input transform is not automatically reapplied or inverted, absent evidence is not treated as an empty value and an unvalidated location cannot acquire an invented application type

#### Scenario: Only metadata was requested

- **WHEN** the caller explicitly selects metadata capture
- **THEN** the browser status and available provenance remain inspectable without reading payloads or returning `data`, a typed body or a claim that either payload conformed

### Requirement: Distinguish the page response from network evidence

Browser results SHALL discriminate `source` and `networkStatus` independently of the schema for the browser-visible `status`. `expectStatus` SHALL check that effective status and preserve provenance on the returned branch. Only complete, attributable and validated evidence may yield typed data. Unknown provenance SHALL NOT default to network. Direct SDK responses do not acquire fictitious browser evidence.

#### Scenario: Network and cache produce the same effective status

- **WHEN** an initially observed 200 from the network is followed by a confirmed cache hit without an origin call
- **THEN** the first has `source: 'network'` and `networkStatus: 200`; the second has `source: 'cache'`, `status: 200` and `networkStatus: undefined`, never zero or an inferred 200
- **AND** a caller asserting actual backend traffic cannot use the cached 200 as proof, even if its payload is available and valid

#### Scenario: A cache revalidation returns a different wire status

- **WHEN** a verified revalidation returns 304 and the browser presents a cached representation as 200
- **THEN** expose `source: 'revalidated'`, `networkStatus: 304` and `status: 200`; validate the complete effective representation against 200 if available, never parse a 304 as the cached bytes
- **AND** a 304 without proof of reuse does not establish a revalidation or authorize manufacturing an effective 200

#### Scenario: Service Worker or unavailable provenance

- **WHEN** a Service Worker synthesizes a reply or forwards a fetch on behalf of the page
- **THEN** both page results identify `source: 'service-worker'` with no asserted `networkStatus` for that page hop; an independently observed upstream fetch remains separate evidence
- **AND** if worker, cache or network attribution cannot be established, expose `source: 'unknown'` and `networkStatus: undefined` only as metadata when the effective status is known; full observation rejects insufficient evidence

#### Scenario: CORS hides an actual response

- **WHEN** a preflight refuses the request, or the preflight succeeds and an intermediary records a 200 that CORS denies to the page
- **THEN** the observation does not return the intermediary's status or body as a successful page response; distinguish a blocked action from a typed business rejection or an absent response
