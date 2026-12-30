# test-sweeps Specification

## Purpose

Run independent named checks over one expensive scenario to the end and fail once, so a single test run shows every finding. `sweep` is exported by `tinfra/vitest`.

## Requirements

### Requirement: Run independent checks to the end over one scenario

`tinfra/vitest` SHALL export `sweep(options?)`, which returns a `Sweep` with `steps`, `run(name, body)` and `finish()`. `run` SHALL await `body`, record `{ name, ok }` plus `error` when `body` throws synchronously or rejects, and SHALL NOT rethrow. A step name MAY repeat and `run` MAY be called after `finish`. Each step SHALL print `=== <name>` before it and `PASS <name>` or `FAIL <name>: <message>` (message cut at 600 characters) after it, through `options.log` or, by default, `console.log`.

#### Scenario: Every step passes

- **WHEN** a test runs steps that all succeed and calls `finish()`
- **THEN** `steps` lists them in order with `ok: true`, the summary lists a `PASS` per step and `finish()` does not throw

#### Scenario: One step fails and the rest still run

- **WHEN** the first of three steps throws
- **THEN** the other two run, `steps` records the error of the first as thrown, and `run` resolved without throwing

#### Scenario: A synchronous throw and a non-Error value

- **WHEN** a step body throws synchronously, or throws a value that is not an `Error`
- **THEN** it is recorded like a rejection, and the value stays as thrown on its step

#### Scenario: Default log

- **WHEN** `sweep()` is called without `log`
- **THEN** its lines are written with `console.log`, so they appear in the output of the test run

### Requirement: Fail once, at the end, with every cause

`finish()` SHALL print `===== SWEEP SUMMARY` and then one `PASS  <name>` or `FAIL  <name>  ← <message>` (message cut at 300 characters) per step. When any step failed it SHALL throw an `AggregateError` of the step errors, wrapping a value that is not an `Error` in an `Error`, with the message `N of M steps failed: a; b`. It SHALL NOT throw when every step passed or none ran.

#### Scenario: Finish reports the count and the names

- **WHEN** two of three steps failed
- **THEN** `finish()` throws an `AggregateError` whose message is `2 of 3 steps failed: ` followed by the two names separated by `; `, and whose `errors` are the two errors

#### Scenario: No steps

- **WHEN** `finish()` is called before any step ran
- **THEN** it prints the summary header and does not throw
