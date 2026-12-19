# Specification Delta

## ADDED Requirements

### Requirement: Cancel Vitest before closing hosted resources

This proposed change SHALL stop the Vitest runner on programmatic cancellation, with or without resource inference, and SHALL wait for its shutdown before releasing resources. If execution and cleanup both fail, the reported failure SHALL preserve both causes.

#### Scenario: The caller cancels an active test

- **WHEN** the caller aborts while a Vitest test is running against hosted resources
- **THEN** Tinfra shuts down the runner, releases the host, and fails the command with the cancellation reason rather than reporting success

#### Scenario: Cleanup fails after execution fails

- **WHEN** the test execution and host cleanup both fail
- **THEN** Tinfra reports both failures

### Requirement: Include directly registered tests in resource inference

This proposed change SHALL apply the existing inference rules to direct `t.test(runner)(...)` registrations, including explicit `needs` and supported inline destructuring.

#### Scenario: A direct registration needs a binding

- **WHEN** a selected direct registration declares or infers a binding while inference is enabled
- **THEN** Tinfra hosts the binding and passes it to the test as for a registration through a local variable
