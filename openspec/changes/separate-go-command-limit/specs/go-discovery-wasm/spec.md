## MODIFIED Requirements

### Requirement: Each analysis is isolated and cancellable

Every analysis SHALL run in its own Go runtime outside the caller's JavaScript context, honour `AbortSignal` from the adapter's discovery context, bound captured output, and leave the caller's arguments, environment, globals and exit status unchanged.

#### Scenario: Cancellation

- **WHEN** the signal aborts while Go commands or the analysis are running
- **THEN** they are terminated, discovery fails, no process or worker stays behind and nothing is cached

#### Scenario: Concurrent analyses

- **WHEN** several analyses run at once and one is cancelled
- **THEN** each of the others returns the report for its own sources

## ADDED Requirements

### Requirement: Compiling dependencies does not count against the analysis limit

The host `go env` and `go list`, which compiles the dependencies, SHALL share a 5 minute limit, and the analysis that follows SHALL have its own 30 second limit. An explicit `analyzer` executable runs both steps itself and SHALL have 5 minutes 30 seconds. A failure at a limit MUST name the step and the limit.

#### Scenario: Cold Go build cache

- **WHEN** `go env` and `go list` take longer than 30 seconds but less than 5 minutes
- **THEN** discovery continues to the analysis

#### Scenario: A step exceeds its limit

- **WHEN** the Go commands, the analysis or the explicit executable exceed their limit
- **THEN** they are terminated and discovery fails naming that step and its limit
