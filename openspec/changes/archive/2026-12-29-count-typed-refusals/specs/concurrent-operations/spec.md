## MODIFIED Requirements

### Requirement: Compare outcomes

An operation SHALL count as refused when it throws, or when it returns a `Response` that is not `ok` or a value whose `response` is one, as Tinfra's typed clients do, and as accepted otherwise. Two outcomes SHALL be equal when both operations had the same fate and the values of `read` are equal. The `id` of the attempt inside the texts of `read` SHALL NOT count as a difference.

#### Scenario: The identifier of the attempt

- **WHEN** `given` creates a team called `team-${id}` and `read` returns its name
- **THEN** the runs of an order are equal, although `id` is new in each

#### Scenario: A typed client that does not throw

- **WHEN** an operation returns `client.result(…)` or `client.raw(…)` and the application answered 401 in both orders
- **THEN** `atOnce` rejects with `scenario_failed` and names that operation and `401`
