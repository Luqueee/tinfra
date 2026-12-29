## ADDED Requirements

### Requirement: Give each test a signal

The callback of a test SHALL receive a second argument, separate from its bindings, whose `signal` is an `AbortSignal`. It SHALL be the signal that the runner gives to that test. With `bun:test`, which gives none, it SHALL abort when the `timeout` option of that test passes. In any other case it SHALL never abort.

#### Scenario: The runner stops the test

- **WHEN** a test of Vitest or `node:test` exceeds its timeout
- **THEN** its `signal` aborts, and what received it can stop

#### Scenario: A binding with the same name

- **WHEN** a project has a binding called `signal`
- **THEN** the first argument has the binding and the second one has the signal of the test

#### Scenario: A runner without signals

- **WHEN** a runner adapter calls the body without a context
- **THEN** the test still gets a `signal`, which does not abort
