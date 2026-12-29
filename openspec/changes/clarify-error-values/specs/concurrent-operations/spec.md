## MODIFIED Requirements

### Requirement: Reject a scenario that cannot be judged

`atOnce` SHALL reject with `scenario_failed`, trying nothing at once, when two runs of an order differ, an operation is refused in both orders, `given` or `read` throws in these runs, or `read` returns a `Response`, because any two are equal when compared. The message SHALL name the order and, when `read` differs between the runs, up to ten paths that differ, with both values and without ids.

#### Scenario: A value that is always different

- **WHEN** `read` returns `{ members: 1, updatedAt, updatedBy }` and the last two are new in each run
- **THEN** `atOnce` rejects, names both with both of their values, says to leave out of `read` what is new each time and to check what `given` creates if a value should be the same

#### Scenario: An operation that never works

- **WHEN** `first leaves` answers 401 in both orders
- **THEN** `atOnce` rejects and names the operation and its answer, instead of passing without having tried anything
