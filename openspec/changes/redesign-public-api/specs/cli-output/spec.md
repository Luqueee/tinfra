# Proposed 1.0 delta: exit codes of test runs and safe causes ([Q04](../../plan.md), Tinfra specification §4.6)

## MODIFIED Requirements

### Requirement: Errors show the message, not the stack

A failed command SHALL print its message and one `caused by:` line per cause; `--verbose`, on any command, adds the stack frames of Tinfra's errors. `tinfra test` SHALL exit as "Exit with one predictable code" says, others as before. An error that Tinfra did not create SHALL show only its name, safe code and certain position, in verbose mode too, and stay whole in `cause`. Printing SHALL mask URL credentials and bearer tokens, run no code of an error and never replace the failure.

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

- **WHEN** the chain has more than five links, or a `cause` refers back to an error already shown, with or without `--verbose`
- **THEN** no link more than five levels below the error is printed, and each error appears once

#### Scenario: A cause that is not an error

- **WHEN** a `cause` is a string or another value
- **THEN** only its type is printed, and none of its properties is read

#### Scenario: An aggregate error

- **WHEN** the error is an `AggregateError` such as `Execution and cleanup failed`
- **THEN** each member (at most five) gets an indented `caused by:` line under the same rules, unless it is empty or repeats the line before it

#### Scenario: Verbose

- **WHEN** the same command runs with `--verbose`
- **THEN** the stack frames of Tinfra's errors are added, and a cause that Tinfra did not create still shows only its name, code and position

#### Scenario: The user's own code fails

- **WHEN** `tinfra.config.ts` throws an error of its own
- **THEN** the message of Tinfra names the file and the stage, and the `caused by:` line shows only the name, code and, when it is certain, the file and line of that error
- **AND** a caller of the SDK finds the original error, with its message and stack, in `cause`

#### Scenario: A hostile cause

- **WHEN** a cause has a `toString` that throws, a null prototype, or a secret in its message or properties, with or without `--verbose`
- **THEN** the original message and exit code survive, and the secret of that cause is not printed; a code that is not a short plain identifier is left out

## ADDED Requirements

### Requirement: Exit with one predictable code

`tinfra test` SHALL exit with 0 only for a confirmed pass, 1 for a failed test or an `incomplete` check, 2 for a configuration or usage error, 3 for an infrastructure or internal failure and 130 when the user cancels. With several failures, the first that applies of 130, 3, 2 and 1 SHALL win. The report SHALL still show the test failure first.

#### Scenario: A test and a release fail

- **WHEN** an assertion fails and a database cannot be released afterwards
- **THEN** the report shows the assertion first and the release failure after it, and the command exits with 3

#### Scenario: A check could not finish

- **WHEN** the only problem is a check that ends `incomplete`
- **THEN** the command exits with 1 and the report says `incomplete`, not that a violation was found

#### Scenario: A test file does not compile

- **WHEN** the runner reports a test file that it cannot load
- **THEN** it counts as a failed test and the command exits with 1

#### Scenario: The runner never confirms its result

- **WHEN** a worker exits with 0 without confirming its results and closure
- **THEN** the command exits with 3
