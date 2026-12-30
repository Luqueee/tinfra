# Specification Delta

## ADDED Requirements

### Requirement: Compose Tinfra operations without a CLI process

`@tinfra/kit` SHALL keep its independent programmatic setup surface and existing manifest, consent, redaction and diagnostics contracts. Under this proposal Kit SHALL compose `tinfra` operations, share primitives with terminal commands without duplicating them, and neither depend on nor invoke the CLI. `tinfra` SHALL NOT depend on Kit.

#### Scenario: Use Kit in a script without a CLI installation

- **WHEN** a script installs Kit and its declared dependencies but not `@tinfra/cli`
- **THEN** it can inspect, plan, render and probe through structured APIs; the probe reports the required consent and starts nothing until the caller provides it

#### Scenario: Compare a shared setup step

- **WHEN** Kit and the CLI invoke the same project inspection or configuration write operation on the same input
- **THEN** they receive the same facts, validation and ownership decisions, while retaining their respective presentation and workflow policies
