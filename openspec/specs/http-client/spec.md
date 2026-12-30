## Purpose

Describe the experimental Fetch-based raw and contract-aware HTTP client. Evidence: `packages/tinfra/README.md` and `packages/tinfra/test/protocols/clients/http/client/`.

The adapter is experimental and unpublished. ADRs `docs/decisions/0003-http-contract-vertical-slice.md` and `0006-http-methods-and-parameters.md` describe the architectural direction and the narrower discovered-project contract respectively; the latter's prohibition on DELETE bodies is not a general rule for manual HTTP operations.

## Requirements

### Requirement: Raw and manual clients

The HTTP adapter SHALL support raw requests without a contract and manual operations defined with Standard Schema without the compiler or code generation.

#### Scenario: Make a raw request

- **WHEN** a caller creates a client with a base URL and invokes `get` on a path
- **THEN** the client returns the HTTP response without requiring an imported contract

#### Scenario: Define a manual operation

- **WHEN** a caller supplies a manual contract with request and response schemas
- **THEN** the client can validate and execute that operation without generated files

#### Scenario: Use a raw client

- **WHEN** a caller uses `get` without a contract
- **THEN** it receives the unvalidated Fetch `Response`, including unsuccessful statuses, and may supply a custom `fetch` implementation

#### Scenario: Use optional input

- **WHEN** all structured input locations accept `undefined`
- **THEN** the caller may omit the input, or pass `undefined` before request options; legacy GET `params` use a flat input rather than the structured `path`, `query`, `headers` and `body` object

### Requirement: Contract execution and results

The client SHALL support GET, POST, PUT, PATCH and DELETE operations, reject GET bodies, validate request and response schemas, and distinguish convenience calls, status-aware results and raw exchanges.

#### Scenario: Inspect a declared failure

- **WHEN** a response has a declared unsuccessful status and a valid body
- **THEN** `result` returns the declared status and decoded data while `call` throws `HttpStatusError`

#### Scenario: Exercise negative request validation

- **WHEN** `raw` is called with `validateRequest: false`
- **THEN** request validation and schema transforms are skipped, wire serialization checks still apply, and the exchange includes response validation evidence

#### Scenario: Decode a declared JSON response

- **WHEN** a status-specific response declares JSON
- **THEN** the response requires a JSON media type and its decoded data is validated; the legacy GET response retains its earlier media-type behavior

#### Scenario: Encounter an undeclared status or invalid response

- **WHEN** a status-specific contract receives an undeclared status, malformed JSON, an incorrect media type, a nonempty declared-empty body or schema-invalid data
- **THEN** `call` and `result` reject with the corresponding status, parse or validation error, while `raw` returns the response and response-validation failure evidence

#### Scenario: Inspect a raw exchange

- **WHEN** a contract operation is executed with `raw`
- **THEN** the exchange includes the `Response`, available body text, request-validation state and response-validation result independently of whether the HTTP status is successful

#### Scenario: Apply schema transformations

- **WHEN** a request schema validates or asynchronously transforms input
- **THEN** its output is serialized on the wire, and response schema output is returned as decoded data; no reverse transformation is inferred

#### Scenario: Receive an empty declared response

- **WHEN** a declared status has an `undefined` response schema
- **THEN** an empty body validates as `undefined` and a nonempty body fails validation

### Requirement: HTTP serialization and numeric safety

The client SHALL serialize path scalars and arrays, form-style exploded query arrays, comma-separated header arrays and JSON bodies according to its documented subset, preserving the distinction between absent `undefined` and JSON null, false or zero.

#### Scenario: Serialize query arrays

- **WHEN** a query parameter is an array
- **THEN** the client serializes it as repeated keys

#### Scenario: Reject unsafe numeric values

- **WHEN** a response JSON number has more than 15 significant digits, is non-finite, underflows to zero or is an unsafe integer
- **THEN** validation rejects it instead of silently accepting a lossy number

#### Scenario: Reject unsafe request numbers

- **WHEN** a request contains a non-finite or unsafe integer value
- **THEN** serialization rejects it

#### Scenario: Limit validated responses

- **WHEN** a validated response exceeds 1 MiB
- **THEN** the client rejects it

#### Scenario: Interpolate a path

- **WHEN** a path placeholder uses `:name` or `{name}`
- **THEN** the corresponding scalar or simple array is percent-encoded, arrays are comma-separated, missing parameters and `.` or `..` path segments are rejected

#### Scenario: Serialize other locations

- **WHEN** headers or query values are supplied
- **THEN** header names are case-insensitive, header arrays use commas, query arrays use repeated keys, and `undefined` entries are omitted; nested parameter objects and other serialization styles are unsupported

### Requirement: Credential containment and cancellation

The client SHALL support bearer credentials and header API keys, prevent credential-bearing requests from following redirects or leaving the configured origin, and accept a request cancellation signal.

#### Scenario: Redirect an authenticated request

- **WHEN** a credential-bearing request receives a redirect
- **THEN** the redirect is rejected rather than forwarding credentials

#### Scenario: Reject a credential conflict

- **WHEN** a bearer or header API-key credential would overwrite a request header
- **THEN** the client rejects the request instead of replacing that header; query API-key credentials are unsupported

#### Scenario: Authenticate a bound contract client

- **WHEN** a binding with a `contract` (handwritten or generated) sets `credentials`
- **THEN** its `client` sends them on every request; `credentials` without a `contract` is rejected

#### Scenario: Keep operation URLs on the configured origin

- **WHEN** a request URL resolves to a different origin or contains URL user information
- **THEN** the client rejects it, including for requests without configured credentials

#### Scenario: Cancel a request

- **WHEN** a caller supplies an `AbortSignal` in request options
- **THEN** the signal is forwarded to Fetch, including for raw GET requests
