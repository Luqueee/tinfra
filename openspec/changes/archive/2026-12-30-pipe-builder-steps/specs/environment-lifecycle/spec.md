## ADDED Requirements

### Requirement: Compose builder steps in application order

A `Tinfra` description SHALL offer `pipe(fn)`, which calls `fn` exactly once, synchronously, with that same description and returns the value `fn` returns. `pipe` SHALL NOT change the description or copy it, and the type of each step SHALL be checked against the type returned by the previous one, so that a step cannot use a binding the earlier steps did not declare and the result exposes every binding the steps declared. The result type is not restricted to `Tinfra`.

#### Scenario: Chain helpers that add bindings

- **WHEN** `tinfra.pipe(withDb).pipe(withCache)` is built, where each helper binds one name
- **THEN** the result is the same project as `withCache(withDb(tinfra))` and starting `['db', 'cache']` acquires both

#### Scenario: A step needs a binding that is missing

- **WHEN** a helper typed for a stack with `db` is piped from a stack without `db`
- **THEN** compilation fails

#### Scenario: Function receives the same instance

- **WHEN** `t.pipe(fn)` is called
- **THEN** `fn` runs once with `t` itself, `t` is unchanged, and `pipe` returns what `fn` returned

#### Scenario: Function throws

- **WHEN** `fn` throws
- **THEN** `pipe` throws the same error and no description is produced
