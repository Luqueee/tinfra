## MODIFIED Requirements

### Requirement: Try two clients at once

For each example and variant, `survives` SHALL run two clients at the same time with the same `id` and data, and SHALL hold matching calls to a service for a bounded time so that they meet. If both clients fail, one SHALL try again after the application is quiet. `check` SHALL then hold and, unless `allowCrashes` is `true`, no client SHALL have crashed. A crash SHALL NOT by itself break an attempt with a broken call.

#### Scenario: A repeated purchase

- **WHEN** both clients buy with the same `id`, the application charges twice and `check` expects one charge
- **THEN** the attempt is reported as broken under `twice at once`

#### Scenario: One of two clients crashes

- **WHEN** the application answers 500 to the second client and `check` holds
- **THEN** the attempt is reported as broken under `twice at once`, and the same application that answers 409 passes

#### Scenario: What a crash is

- **WHEN** `run` returns a status of 500 or more, throws an error whose `response` is a `Response` with such a status, or throws a `TypeError` without a `response`, also when the client tries again
- **THEN** that client crashed, and any other thrown error is a refusal

#### Scenario: A crash and a failed check

- **WHEN** a client crashes and `check` fails
- **THEN** the report says what `check` said; when only the crash is wrong, it says not to crash and names `allowCrashes`

#### Scenario: A crash that is expected

- **WHEN** the same application runs with `allowCrashes: true`
- **THEN** `twice at once` passes because `check` holds

#### Scenario: A service is unreachable

- **WHEN** the application answers 503 because the call to its service was broken, and the retry of the client leaves the state that `check` expects
- **THEN** the attempt passes

### Requirement: Tell refused data from broken behavior

An unbroken small change SHALL be broken when its client crashed, as in `twice at once`, or when it is accepted and `check` fails. It SHALL be refused, and not a failure, when `given` rejects it or when its client saw any other error. `allowCrashes` SHALL NOT change this. When changes were refused, `survives` SHALL run the example once more and say in the report if the application now refuses it too.

#### Scenario: Validation works

- **WHEN** the application answers 422 to `total: -1`
- **THEN** the change counts as refused and the scenario can still pass

#### Scenario: The application crashes

- **WHEN** the application answers 500 to an empty text
- **THEN** the change is broken even if `check` would pass

#### Scenario: The attempts used something up

- **WHEN** the application refuses the original example after the changes, for example because stock ran out
- **THEN** the report says so and suggests creating it in `given`

#### Scenario: A small change crashes and crashes are allowed

- **WHEN** the scenario has `allowCrashes: true` and `run` throws `HttpStatusError` with status 500 for `total: 0`
- **THEN** the change is broken
