## MODIFIED Requirements

### Requirement: Allow a refusal that a retry solves

When an outcome matches neither order, or `read` throws, and the application refused an operation, `atOnce` SHALL send each refused operation once more, one after the other, read again and compare again. A crash SHALL be sent again as a refusal is, and SHALL still count as a crash.

#### Scenario: The loser has to try again

- **WHEN** both orders accept both edits, and at once the application answers 409 to one of them without applying it
- **THEN** that edit is sent again and the attempt passes if the result is that of one edit after the other

#### Scenario: A crash without damage

- **WHEN** at once the application answers 500 to one operation in 39 of 100 attempts, and every result is that of one of the orders
- **THEN** `atOnce` rejects with `operation_crashed`, and the message has the name of the operation, `500` and `39 of 100`

## ADDED Requirements

### Requirement: Tell a crash from a refusal

An operation SHALL count as crashed when it returns a status of 500 or more, when it throws an error whose `response` is a `Response` with such a status, or when it throws a `TypeError`. Any other error that it throws SHALL be a refusal.

#### Scenario: The connection closes

- **WHEN** the application closes the connection of one operation and `fetch` throws a `TypeError`
- **THEN** it counts as a crash

#### Scenario: A client that throws its own error

- **WHEN** an operation throws an error that is not a `TypeError` and has no `Response`
- **THEN** it counts as a refusal

### Requirement: Fail when an operation crashes

A crash that leaves what one of the orders leaves SHALL NOT stop the attempts. When all attempts end and at least one had a crash, `atOnce` SHALL reject with a `TinfraError` coded `operation_crashed`, whose message names each operation that crashed, what it got and in how many attempts. A result that neither order leaves SHALL still reject with `neither_order` at the first broken attempt.

#### Scenario: A crash beside a worse defect

- **WHEN** the application answers 500 in the first attempt and leaves a result that neither order leaves in the third
- **THEN** `atOnce` rejects with `neither_order` in the third attempt

### Requirement: Fail when an operation crashes without concurrency

When an operation crashes in one of the two orders and not in the other, `atOnce` SHALL reject with `operation_crashed` before trying both at once, and the message SHALL name that order. When it is refused or crashes in both, `scenario_failed` applies.

#### Scenario: A crash without concurrency

- **WHEN** an operation answers 500 when it goes second, and 200 when it goes first
- **THEN** `atOnce` rejects with `operation_crashed` and names that order, without trying both at once

### Requirement: Accept crashes that the user expects

A scenario MAY have `allowCrashes`. When it is `true`, a crash SHALL be a refusal like any other.

#### Scenario: An application that crashes on a conflict by design

- **WHEN** `allowCrashes` is `true`, the application answers 500 to one operation, and sending it again gives what one of the orders gives
- **THEN** the attempt passes
