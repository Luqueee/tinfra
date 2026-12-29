## MODIFIED Requirements

### Requirement: Fail the test with the difference

`atOnce` SHALL stop at the first broken attempt and reject with a `TinfraError` coded `neither_order`. Its message SHALL name both operations, what each one got, which attempt it was, and where the value of `read` differs from the closest order, or that value when only what was accepted differs. The trace of any `TinfraError` it rejects with SHALL start where `atOnce` was called. It SHALL resolve without a value when nothing broke.

#### Scenario: Any test runner

- **WHEN** `atOnce` rejects inside a test of Vitest, `node:test` or `bun:test`
- **THEN** that test fails and its output contains the message and the line of the test

#### Scenario: Only what was accepted differs

- **WHEN** both members are in the team as after either order, but the application refused one of them
- **THEN** the message says which one was refused and shows what `read` returned
