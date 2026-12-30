# Specification Delta

## MODIFIED Requirements

### Requirement: Generate contracts for source-backed bindings

The CLI SHALL discover sources declared on bindings of the exported `tinfra` object and generate `.tinfra/<name>/contract.ts`. A configured OpenAPI output requires a source. The generated contract can be imported and bound to the resource to provide its typed client.

This proposed change SHALL make HTTP binding generation refuse to replace a contract output that lacks the binding's existing Tinfra-generated header. A symbolic link at the contract output SHALL NOT be followed or replaced.

#### Scenario: Check a source-backed binding

- **WHEN** `tinfra generate --check` processes a source-backed binding
- **THEN** it reports a missing or changed contract or configured OpenAPI output without writing either

#### Scenario: Select a nonexistent source binding

- **WHEN** a caller selects a name that is not a source-backed binding
- **THEN** configuration loading reports an unknown source binding

#### Scenario: A hand-written contract occupies the output path

- **WHEN** generation finds a hand-written `contract.ts` at the planned output path
- **THEN** it refuses to overwrite the file and reports the conflicting path

#### Scenario: A previously generated contract is stale

- **WHEN** a prior contract has the binding's Tinfra-generated header and the source changes
- **THEN** generation updates the existing contract
