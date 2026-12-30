## MODIFIED Requirements

### Requirement: Fail the test when something broke

`survives` SHALL resolve to a `SurvivalReport` when nothing broke. Otherwise it SHALL reject, after trying everything, with `Fragile`, a `TinfraError` coded `fragile` that carries the same `report` and whose message is its text. The trace of any `TinfraError` it rejects with SHALL start where `survives` was called.

#### Scenario: Any test runner

- **WHEN** `survives` rejects inside a test of Vitest, `node:test` or `bun:test`
- **THEN** that test fails and its output contains the report and the line of the test
