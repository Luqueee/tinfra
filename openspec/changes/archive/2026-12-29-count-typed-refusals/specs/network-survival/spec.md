## MODIFIED Requirements

### Requirement: Check the scenario before breaking anything

`run` SHALL count as failed for the client when it throws, or when it returns a `Response` that is not `ok` or a value whose `response` is one, as Tinfra's typed clients do; `check` SHALL count as failed when it throws or returns `false`. Each example and variant SHALL first run once unbroken. If it fails, `survives` SHALL reject with a `TinfraError` coded `scenario_failed` saying that it fails on its own, with the original error as `cause` when there is one.

#### Scenario: The scenario does not work yet

- **WHEN** `check` fails in the unbroken attempt
- **THEN** `survives` rejects with `scenario_failed` naming the variant, and no call was broken

#### Scenario: A typed client that does not throw

- **WHEN** `run` returns `client.result(…)` or `client.raw(…)` and the application answered 422
- **THEN** `survives` rejects with `scenario_failed` and says that the client saw 422
