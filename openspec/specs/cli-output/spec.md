# cli-output Specification

## Purpose

Describe how the `tinfra` command reports what it does: readable messages for the developer, plain text where a person is not watching.

## Requirements

### Requirement: One readable report for every command

The `tinfra` command SHALL write its own messages through one logger with the levels start, success, info, warn and error, each with its own icon or label and color on a terminal, and without a timestamp. Messages of `tinfra test`, `generate`, `introspect` and `compose` SHALL use it. Output of the test runner, of the migration command and of the user's code SHALL NOT change.

#### Scenario: Starting and finishing resources

- **WHEN** `tinfra test` acquires and releases resources
- **THEN** it reports that it is starting the named resources and that they are ready, before the runner prints anything

#### Scenario: A generated file

- **WHEN** `tinfra introspect db` writes a schema
- **THEN** it reports it as a success with the path

### Requirement: Plain text without a terminal

When standard output is not a terminal, or `NO_COLOR` is set, the logger SHALL write plain text without color codes or icons that need a terminal. The stream of each level SHALL stay as it is today: success and info on standard output, warn and error on standard error. Exit codes SHALL NOT change.

#### Scenario: Continuous integration

- **WHEN** `tinfra test` runs with output piped to a file
- **THEN** the file contains plain lines without escape codes, and the exit code is that of the tests

### Requirement: Errors show the message, not the stack

A command that fails SHALL print the error message as an error and exit as before. Without `--verbose` it SHALL also print one indented `caused by: <message>` line per link of the cause chain, with no stack. With `--verbose` it SHALL print the stack and the cause chain as before. `--verbose` SHALL be accepted by every command. The `message` of the errors the library throws SHALL NOT change.

#### Scenario: A failing command

- **WHEN** `tinfra introspect missing` fails
- **THEN** the message is printed as an error, with no stack

#### Scenario: A failing resource with a cause

- **WHEN** a resource fails and its error has a `cause` whose own `cause` is a connection error
- **THEN** `[error] Resource apiDb failed during acquire` is followed by one `caused by:` line for each, and the exit code is unchanged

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

### Requirement: Kept databases are a warning

The list of databases that `keep: 'on-failure'` left in place SHALL be written as a warning, one URL per line, followed by the prompt that waits for Enter, with the same behavior as before when there is no terminal.

#### Scenario: Databases were kept

- **WHEN** `tinfra test` finishes with kept databases
- **THEN** it warns with the list and, on a terminal, waits for Enter
