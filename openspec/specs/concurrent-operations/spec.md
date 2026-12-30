# concurrent-operations Specification

## Purpose

Describe how a test checks that two different operations sent at the same time leave an application as if one had happened after the other. Status: implemented as a preview: the API may change in a minor version.

## Requirements

### Requirement: Describe two operations and what can be seen afterwards

`tinfra` SHALL export `atOnce(scenario)`. A scenario SHALL have `run`, with exactly two operations by name, and `read(id, data)`, which returns what a user can see afterwards of the data that both touch. `data` SHALL be the result of `given(id)`, which creates that data, and `id` SHALL be new for each attempt. It SHALL work without a `tinfra.config.ts`, a `network()`, managed infrastructure or a particular test runner.

#### Scenario: Two people leave a team

- **WHEN** `given` creates a team with two members, `run` has `first leaves` and `second leaves`, and `read` returns who is left
- **THEN** each attempt uses a new team, and both operations and `read` receive that team as `data`

#### Scenario: Nothing to compare

- **WHEN** `run` has one operation or three, or `tries` is not a positive integer
- **THEN** `atOnce` rejects with a `TinfraError` coded `scenario_failed` before calling `given`

### Requirement: Learn both orders before trying them at once

`atOnce` SHALL first run each of the two orders twice, one operation after the other, each time with new data. The outcome of an order SHALL be which operations the application accepted and the value of `read`. Both runs of an order SHALL start at least one second apart, so that a date with a resolution of one second also differs.

#### Scenario: The second operation is refused

- **WHEN** deleting a project and then adding a task to it gives 404, and the other order accepts both
- **THEN** both are outcomes that the application may leave, and neither fails the test

### Requirement: Compare outcomes

An operation SHALL count as refused when it throws, or when it returns a `Response` that is not `ok` or a value whose `response` is one, as Tinfra's typed clients do, and as accepted otherwise. Two outcomes SHALL be equal when both operations had the same fate and the values of `read` are equal. The `id` of the attempt inside the texts of `read` SHALL NOT count as a difference.

#### Scenario: The identifier of the attempt

- **WHEN** `given` creates a team called `team-${id}` and `read` returns its name
- **THEN** the runs of an order are equal, although `id` is new in each

#### Scenario: A typed client that does not throw

- **WHEN** an operation returns `client.result(…)` or `client.raw(…)` and the application answered 401 in both orders
- **THEN** `atOnce` rejects with `scenario_failed` and names that operation and `401`

### Requirement: Reject a scenario that cannot be judged

`atOnce` SHALL reject with `scenario_failed`, trying nothing at once, when two runs of an order differ, an operation is refused in both orders, `given` or `read` throws in these runs, or `read` returns a `Response`, because any two are equal when compared. The message SHALL name the order when its two runs differ or `read` throws in it, and, when `read` differs, up to ten paths that differ, with both values and without ids.

#### Scenario: A value that is always different

- **WHEN** `read` returns `{ members: 1, updatedAt, updatedBy }` and the last two are new in each run
- **THEN** `atOnce` rejects, names both with both of their values, says to leave out of `read` what is new each time and to check what `given` creates if a value should be the same

#### Scenario: An operation that never works

- **WHEN** `first leaves` answers 401 in both orders
- **THEN** `atOnce` rejects and names the operation and its answer, instead of passing without having tried anything

### Requirement: Try both operations at once

`atOnce` SHALL then make up to `tries` attempts, 100 by default, each with new data. Each operation SHALL start after its own short random delay, bounded by the usual duration of the operations. An attempt SHALL pass when its outcome equals that of either order.

#### Scenario: The last two members leave

- **WHEN** either order refuses the second member, but at once both are accepted and nobody is left
- **THEN** the attempt is broken

#### Scenario: The application protects the rule

- **WHEN** the application refuses one of the two in every attempt, as each order does
- **THEN** `atOnce` resolves

### Requirement: Allow a refusal that a retry solves

When an outcome matches neither order, or `read` throws, and the application refused an operation, `atOnce` SHALL send each refused operation once more, one after the other, read again and compare again. A crash SHALL be sent again as a refusal is, and SHALL still count as a crash.

#### Scenario: The loser has to try again

- **WHEN** both orders accept both edits, and at once the application answers 409 to one of them without applying it
- **THEN** that edit is sent again and the attempt passes if the result is that of one edit after the other

#### Scenario: A crash without damage

- **WHEN** at once the application answers 500 to one operation in 39 of 100 attempts, and every result is that of one of the orders
- **THEN** `atOnce` rejects with `operation_crashed`, and the message has the name of the operation, `500` and `39 of 100`

### Requirement: Judge what `read` returns

`atOnce` SHALL call `read` as soon as both operations have answered, and once more only after a retry. It SHALL NOT wait for work that the application does later: a `read` that depends on it has to wait by itself. The public documentation SHALL say so.

#### Scenario: Work that ends after the answer

- **WHEN** a worker finishes 200 ms after the application answers and `read` waits until it has finished
- **THEN** the comparison uses the finished work in both orders and at once

### Requirement: Fail the test with the difference

`atOnce` SHALL stop at the first broken attempt and reject with a `TinfraError` coded `neither_order`. Its message SHALL name both operations, what each one got, which attempt it was, and where the value of `read` differs from the closest order, or that value when only what was accepted differs. The trace of any `TinfraError` it rejects with, except `signal.reason`, SHALL start where `atOnce` was called. It SHALL resolve without a value when nothing broke.

#### Scenario: Any test runner

- **WHEN** `atOnce` rejects inside a test of Vitest, `node:test` or `bun:test`
- **THEN** that test fails and its output contains the message and the line of the test

#### Scenario: Only what was accepted differs

- **WHEN** both members are in the team as after either order, but the application refused one of them
- **THEN** the message says which one was refused and shows what `read` returned

### Requirement: Keep payloads out of the message

The message SHALL NOT contain headers, addresses, query strings or bodies of the operations. It MAY contain their names and statuses, values returned by `read`, shortened, and the messages of errors thrown by the user's own functions. The `id` of the attempt SHALL be replaced in what it shows.

#### Scenario: An operation with a token

- **WHEN** a broken attempt sent an `Authorization` header and the answer has a body
- **THEN** the message shows the status and neither of those

### Requirement: Cancel

`atOnce` SHALL accept `signal`. When it aborts, no later attempt SHALL start and `atOnce` SHALL reject with its reason.

#### Scenario: The runner cancels the test

- **WHEN** the signal of the test aborts while both operations run
- **THEN** `atOnce` rejects and no other attempt starts

### Requirement: Tell a crash from a refusal

An operation SHALL count as crashed when it returns a status of 500 or more, when it throws an error whose `response` is a `Response` with such a status, or when it throws a `TypeError`, unless its `response` is a `Response` that is not `ok`: that status then decides. Any other error that it throws SHALL be a refusal.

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
