# Specification Delta

## MODIFIED Requirements

### Requirement: Generate HTTP clients

The generator SHALL produce HTTP clients from a portable contract without starting services or reading framework source. Under the proposed consolidation, standalone generated HTTP clients SHALL use `tinfra/http` and `ajv@8.17.1` rather than the removed HTTP package. Project bindings that already use root `tinfra` retain that import.

#### Scenario: Generate a facade

- **WHEN** a portable contract contains supported operations
- **THEN** generation produces typed client artifacts whose operations use the HTTP adapter and schema validation, and whose imports resolve from the installed candidate

#### Scenario: Reserved operation names

- **WHEN** an operation ID is `raw` or `result`
- **THEN** generation rejects the ID because those names belong to the facade

### Requirement: Generate reproducible unary gRPC bindings

The generator SHALL produce typed unary bindings and codecs from portable contracts. Identical descriptors, pinned tools and options SHALL yield identical artifacts. Generation and checks SHALL use owned-artifact protections; checks SHALL NOT write files or start services. The proposed bindings SHALL use `tinfra/rpc` without changing transport semantics.

#### Scenario: Preserve numeric and presence semantics

- **WHEN** a supported descriptor contains 64-bit integers, optional scalar fields or a oneof
- **THEN** generated types and codecs preserve their values and distinguish the presence cases defined by Protobuf without lossy JavaScript number conversion

#### Scenario: Detect drift without writing

- **WHEN** an owned generated binding is missing, edited or differs from the planned output
- **THEN** check mode reports drift without rewriting files

### Requirement: Coordinate project-wide generation

Under this proposal CLI and programmatic callers SHALL use one `tinfra/project` operation to plan existing source-adapter and resource/importer capabilities without a separate user registry. Only generators plannable and checkable from local inputs SHALL participate. Public planning, checking and writing SHALL remain Promise-based; existing consent and ownership policies apply.

#### Scenario: Plan source and resource capabilities before writes

- **WHEN** a project configures generators contributed by source adapters and resources or importers
- **THEN** Tinfra derives one deterministic plan without a second user-maintained registry and reports unsupported types, missing or invalid dependencies, cycles, duplicate destinations, and detectable ownership conflicts before writing any output
