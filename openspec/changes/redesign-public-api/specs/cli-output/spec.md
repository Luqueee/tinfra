# Proposed 1.0 delta: exit codes of test runs ([Q04](../../plan.md), Tinfra specification §4.6)

## MODIFIED Requirements

### Requirement: Errors show the message, not the stack

A command that fails SHALL print the error message as an error. `tinfra test` SHALL exit as "Exit with one predictable code" says; other commands SHALL exit as before. Without `--verbose` it SHALL also print one indented `caused by: <message>` line per link of the cause chain, with no stack. With `--verbose` it SHALL print the stack and the cause chain as before. `--verbose` SHALL be accepted by every command. The `message` of the errors the library throws SHALL NOT change.

#### Scenario: A failing command

- **WHEN** `tinfra introspect missing` fails
- **THEN** the message is printed as an error, with no stack

#### Scenario: A failing resource with a cause

- **WHEN** a resource fails and its error has a `cause` whose own `cause` is a connection error
- **THEN** `[error] Resource apiDb failed during acquire` is followed by one `caused by:` line for each
- **AND** in `tinfra test` the command exits with 3

#### Scenario: A cause repeats the message

- **WHEN** a cause has the same message as the line before it, or an empty one
- **THEN** it is not printed

#### Scenario: A long or circular chain

- **WHEN** the chain has more than five links, or a `cause` refers back to an error already shown
- **THEN** no link more than five levels below the error is printed, and each error appears once

#### Scenario: A cause that is not an error

- **WHEN** a `cause` is a string or another value
- **THEN** it is printed as `String(cause)`

#### Scenario: An aggregate error

- **WHEN** the error is an `AggregateError` such as `Execution and cleanup failed`
- **THEN** each member's message (at most five members) is printed as an indented `caused by:` line, unless it is empty or repeats the line before it

#### Scenario: Verbose

- **WHEN** the same command runs with `--verbose`
- **THEN** the stack and causes are printed as before, without `caused by:` lines

## ADDED Requirements

### Requirement: Exit with one predictable code

`tinfra test` SHALL exit with 0 only for a confirmed pass, 1 for a failed test or an `incomplete` check, 2 for a configuration, usage or compile error, 3 for an infrastructure or internal failure and 130 when the user cancels. With several failures, the first that applies of 130, 3, 2 and 1 SHALL win. The report SHALL still show the test failure first.

#### Scenario: A test and a release fail

- **WHEN** an assertion fails and a database cannot be released afterwards
- **THEN** the report shows the assertion first and the release failure after it, and the command exits with 3

#### Scenario: A check could not finish

- **WHEN** the only problem is a check that ends `incomplete`
- **THEN** the command exits with 1 and the report says `incomplete`, not that a violation was found

#### Scenario: The runner never confirms its result

- **WHEN** a worker exits with 0 without confirming its results and closure
- **THEN** the command exits with 3
