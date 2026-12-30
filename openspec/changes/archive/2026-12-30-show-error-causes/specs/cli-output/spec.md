## MODIFIED Requirements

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
- **THEN** at most five links are printed and each error appears once

#### Scenario: A cause that is not an error

- **WHEN** a `cause` is a string or another value
- **THEN** it is printed as `String(cause)`

#### Scenario: An aggregate error

- **WHEN** the error is an `AggregateError` such as `Execution and cleanup failed`
- **THEN** each member's message (at most five) is printed as an indented `caused by:` line

#### Scenario: Verbose

- **WHEN** the same command runs with `--verbose`
- **THEN** the stack and causes are printed as before, without `caused by:` lines
