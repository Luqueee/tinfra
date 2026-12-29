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

`atOnce` SHALL reject with `scenario_failed`, without trying anything at once, when the two runs of an order differ, when an operation is refused in both orders, when `given` or `read` throws in one of these runs, or when `read` returns a `Response`, because any two are equal when compared. The message SHALL name the order and, when the runs differ, the paths of the value that did, up to ten.

#### Scenario: A value that is always different

- **WHEN** `read` returns `{ members: 1, updatedAt, updatedBy }` and the last two are new in each run
- **THEN** `atOnce` rejects, names both and says to leave them out of `read`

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

When an outcome matches neither order, or `read` throws, and the application refused an operation, `atOnce` SHALL send each refused operation once more, one after the other, read again and compare again. A status of 500 or more SHALL be a refusal like any other.

#### Scenario: The loser has to try again

- **WHEN** both orders accept both edits, and at once the application answers 409 to one of them without applying it
- **THEN** that edit is sent again and the attempt passes if the result is that of one edit after the other

#### Scenario: A crash without damage

- **WHEN** at once the application answers 500 to one operation, and sending it again gives what one of the orders gives
- **THEN** the attempt passes

### Requirement: Judge what `read` returns

`atOnce` SHALL call `read` as soon as both operations have answered, and once more only after a retry. It SHALL NOT wait for work that the application does later: a `read` that depends on it has to wait by itself. The public documentation SHALL say so.

#### Scenario: Work that ends after the answer

- **WHEN** a worker finishes 200 ms after the application answers and `read` waits until it has finished
- **THEN** the comparison uses the finished work in both orders and at once

### Requirement: Fail the test with the difference

`atOnce` SHALL stop at the first broken attempt and reject with a `TinfraError` coded `neither_order`. Its message SHALL name both operations, what each one got, which attempt it was, and where the value of `read` differs from the closest order. It SHALL resolve without a value when nothing broke.

#### Scenario: Any test runner

- **WHEN** `atOnce` rejects inside a test of Vitest, `node:test` or `bun:test`
- **THEN** that test fails and its output contains the message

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
