## ADDED Requirements

### Requirement: Keep the original error when cleanup also fails

When a test body, a `run` callback or the opening of a stack fails and closing what was acquired also fails, Tinfra SHALL throw an `AggregateError` with the message `Execution and cleanup failed`, whose errors are the original one and then the cleanup one, and whose cause is the original one. When only one of them fails, Tinfra SHALL throw that error unchanged.

#### Scenario: Body and cleanup both fail

- **WHEN** a test body or `run` callback fails and releasing its resources fails too
- **THEN** the thrown `AggregateError` holds the body error first, as its cause as well, and the cleanup error second

#### Scenario: Only the cleanup fails

- **WHEN** the body succeeds and releasing its resources fails
- **THEN** the cleanup error is thrown as it is, not wrapped in `Execution and cleanup failed`
