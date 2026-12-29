# Proposed 1.0 delta: generated contracts ([D01, D05](../../plan.md), ADRs 0003, 0005–0006, 0018–0019)

## MODIFIED Requirements

### Requirement: Generate HTTP clients

The generator SHALL turn a portable contract into typed metadata and validators for the manual HTTP runtime, preserving schema semantics and dependency pins. Emission SHALL NOT read framework source or start services. Standalone and project artifacts SHALL use public entries without `@tinfra/http`, a runtime generator dependency, a second transport or a separate result policy.

#### Scenario: Generate a facade

- **WHEN** a supported operation with path, query, header or body schemas and multiple statuses is emitted for a standalone consumer and for a project
- **THEN** the two artifacts expose the same contract to `http.client` or `http.bind`, and the same structured inputs, transformations, status narrowing, empty responses, validation and cancellation as a compatible manual contract

#### Scenario: Reserved operation names

- **WHEN** a supported document uses operation IDs `raw`, `result`, `get`, `request`, `transport` or `then`
- **THEN** emission does not reserve those names for client helpers and the corresponding operation objects work without promise assimilation; duplicate IDs still fail

### Requirement: Generate contracts for source-backed bindings

`source` on a binding SHALL remain the authoritative input for generation and drift checking. The CLI SHALL emit `.tinfra/<name>/contract.ts` for an HTTP source and any configured, project-owned OpenAPI output. A configured OpenAPI output requires a source. The generated `contract` SHALL be consumable through `client: http.bind(contract)`. Handwritten destinations and symbolic links SHALL NOT be replaced.

#### Scenario: Check a source-backed binding

- **WHEN** check mode sees a missing or changed contract or OpenAPI output
- **THEN** it reports the affected paths without writing either, invoking application code for discovery or starting a service

#### Scenario: Select a nonexistent source binding

- **WHEN** selection names an unknown source binding
- **THEN** configuration loading reports it rather than generating an unrelated binding

#### Scenario: Generate before importing

- **WHEN** a project declares only the source and does not yet have generated files
- **THEN** it can generate the contract offline first, subsequently import and bind it, and still detect later source drift

### Requirement: Generate reproducible gRPC bindings

From supported portable contracts, the generator SHALL produce typed service and message descriptors and codecs for unary and all three streaming modes, usable by `grpc.client` and `grpc.bind`. Identical bytes, pinned tools and options SHALL yield deterministic artifacts. Generation and drift checks SHALL protect owned paths; check mode SHALL NOT write files or start services.

#### Scenario: Preserve numeric and presence semantics

- **WHEN** a supported descriptor contains 64-bit integers, optional scalar fields or a oneof
- **THEN** types and codecs preserve values and distinguish presence cases without lossy JavaScript number conversion

#### Scenario: Bind each method kind

- **WHEN** a descriptor set includes unary and streaming methods
- **THEN** the runtime binds the proper method descriptor and exposes unary `call` and `result` or streaming `open`, typed by the descriptor, without requiring the user to index a generated table by a fully qualified string

#### Scenario: Generate streaming bindings

- **WHEN** a descriptor set contains a bidirectional-streaming method
- **THEN** the emitted service can open a handle whose input and output messages are derived from that method and whose actual service name is preserved on the wire

#### Scenario: Detect drift without writing

- **WHEN** an owned generated binding is missing, edited or differs from the planned output
- **THEN** check mode reports drift without rewriting files

## ADDED Requirements

### Requirement: Distinguish portable compilation from runtime composition

The proposed `tinfra/codegen` entry SHALL keep offline import, portable contract assembly, artifact planning, writing and drift checks distinct from `http.merge` of executable contracts. User code consuming generated HTTP or gRPC contracts SHALL NOT require the original source framework or a compiler to make a call.

#### Scenario: Combine a generated contract with an extra manual operation

- **WHEN** an author adds a disjoint test-only manual operation with `http.merge` to a generated contract
- **THEN** the merged client retains both sets of inferred operations, and neither the owned file nor the external source document is rewritten
