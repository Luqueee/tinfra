## MODIFIED Requirements

### Requirement: Integrate test runners

The environment SHALL support runner integrations for Vitest, node:test and Bun, with session outputs passed from `tinfra test` to test processes.

#### Scenario: Run an example directly with Vitest

- **WHEN** an example intended for `tinfra test` is run with plain Vitest
- **THEN** it fails because the managed session outputs are unavailable
