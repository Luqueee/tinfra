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

`source` SHALL remain authoritative for generation and drift checks. Emit `<effective-output-root>/<name>/contract.ts` for HTTP (`.tinfra` by default) and any configured, project-owned OpenAPI output. OpenAPI output requires a source. The generated contract SHALL work with `http.bind` once available, without requiring an eager import in the configuration that generates it. Handwritten destinations and symbolic links SHALL NOT be replaced.

#### Scenario: Check a source-backed binding

- **WHEN** check mode sees a missing or changed contract or OpenAPI output
- **THEN** it reports the affected paths without writing either, invoking application code for discovery or starting a service

#### Scenario: Select a nonexistent source binding

- **WHEN** selection names an unknown source binding
- **THEN** configuration loading reports it rather than generating an unrelated binding

#### Scenario: Generate from the final configuration on a clean checkout

- **WHEN** the committed configuration already declares the source and its managed client, local source inputs are present, and neither generated files nor caches exist
- **THEN** `tinfra generate api` and the equivalent SDK operation can produce the HTTP contract without configuration edits, stubs, a previous build or a running service
- **AND** the same configuration type-checks after generation and exposes the inferred operations and validators

#### Scenario: Delete and regenerate with no edits

- **WHEN** all owned outputs are removed from that checkout and generation is repeated, then a source operation changes and generation runs again
- **THEN** identical inputs reproduce identical artifacts, the changed source updates runtime and inferred operations together, and configuration bytes are unchanged throughout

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

### Requirement: Bootstrap without loading generated runtime values

The supported configuration for HTTP and gRPC SHALL be executable for planning from authoritative inputs alone. No import in its runtime dependency closure may require the output being planned. Resolve generated values only for execution after successful generation or freshness checks, by project, binding, protocol and effective root. The public reference syntax remains pending P10.

#### Scenario: The output is missing or not executable

- **WHEN** `generate --check` or `checkProjects` encounters an absent output or an owned output whose old runtime imports no longer resolve
- **THEN** it reports the affected paths as drift without evaluating that module, writing outputs or caches, contacting a service or falling back to a different root
- **AND** regeneration from the original sources does not execute old output and still enforces the applicable writer's ownership and integrity checks

#### Scenario: Recover a descriptor-backed client independently

- **WHEN** the original descriptor set and dependencies exist but its generated services and codecs do not, and another binding also lacks output
- **THEN** selecting the RPC binding alone regenerates its descriptors and codecs without needing the other binding's output; a typed consumer sees its unary and streaming methods after generation

#### Scenario: Resolve one root and one contract identity

- **WHEN** a CLI output override differs from the configured root and `.tinfra` contains another contract for the same name
- **THEN** planning, checking and execution use only the selected project's effective root and matching binding, with no silent fallback to the other contract, its cached module or declarations

#### Scenario: A real input is missing

- **WHEN** a user module, declared OpenAPI source or required descriptor is missing, or a destination violates ownership or path policy
- **THEN** the command reports the actual input or destination fault without suppressing module errors, rewriting the configuration or fabricating an empty contract

### Requirement: Distinguish portable compilation from runtime composition

The code generation capability SHALL keep offline import, portable contract assembly, artifact planning, writing and drift checks distinct from `http.merge` of executable contracts. User code consuming generated HTTP or gRPC contracts SHALL NOT require the original source framework or a compiler to make a call.

#### Scenario: Combine a generated contract with an extra manual operation

- **WHEN** an author adds a disjoint test-only manual operation with `http.merge` to a generated contract
- **THEN** the merged client retains both sets of inferred operations, and neither the owned file nor the external source document is rewritten
