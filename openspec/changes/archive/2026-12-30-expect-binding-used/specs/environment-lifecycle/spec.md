## ADDED Requirements

### Requirement: Fail a session when a binding that had to be used was not

`Tinfra.bind` SHALL accept `expect: { used, reason?, timeoutMs? }` for any resource kind; `used` receives the outputs of the resource and answers whether it was used. Tinfra SHALL evaluate it once per session, after the code that uses the session finishes and before the resource is released, only for a binding started in that session, and SHALL release every resource even when a check fails.

#### Scenario: The simulator was used

- **WHEN** a binding declares `expect.used` and it resolves to `true` after the tests
- **THEN** the session ends without error

#### Scenario: The simulator was not used

- **WHEN** every test passes but `expect.used` resolves to `false`
- **THEN** `tinfra test` exits with a non-zero code and the resource was released after the check

#### Scenario: The binding was not started

- **WHEN** a session starts only other bindings, for example because `inferNeeds` left this one out
- **THEN** `expect.used` is not called and the session does not fail

### Requirement: Report a failed expectation without hiding the cause

A `used` that returns `false` or rejects SHALL fail with a `TinfraError` coded `expectation_failed` whose message names the binding and includes `reason`; a rejection SHALL be its `cause`. Several failures SHALL be one `AggregateError`. Tinfra SHALL NOT print the outputs of the resource. When the scope closes with `failed: true`, including when `tinfra test` fails, the checks SHALL NOT run.

#### Scenario: The message names the binding

- **WHEN** `expect.used` resolves to `false` with `reason: 'the Core never reached the simulator'`
- **THEN** the error says that binding "was expected to be used during the session" followed by the reason

#### Scenario: The check cannot be made

- **WHEN** `expect.used` throws
- **THEN** the session fails with `expectation_failed` and the thrown error is its cause

#### Scenario: A probe never settles

- **WHEN** `expect.used` has not settled after its deadline, 30 seconds unless `expect.timeoutMs` says otherwise
- **THEN** the session fails with `expectation_failed`, its cause says the check did not settle within that deadline in milliseconds, and the resources are still released

#### Scenario: A slower deadline

- **WHEN** `expect.timeoutMs` is `60000` and `expect.used` answers after 40 seconds
- **THEN** the answer counts and the session ends as it would for any other answer

#### Scenario: A test already failed

- **WHEN** a test fails and a binding with `expect` was not used
- **THEN** only the test failure is reported and `expect.used` is not called

### Requirement: Validate the deadline of a check before starting

`expect.timeoutMs`, when present, SHALL be a positive integer number of milliseconds no larger than 2147483647 (the longest delay a Node timer supports). Planning the session SHALL fail with a `TinfraError` coded `invalid_binding` that names the binding when it is not, before any resource is started.

#### Scenario: An invalid deadline

- **WHEN** `expect.timeoutMs` is `0`, negative, fractional, `NaN` or infinite
- **THEN** starting the session fails with `invalid_binding` naming the binding, and nothing was started

### Requirement: Check expectations where the resources are released

The check SHALL run once at the end of `tinfra test`, whatever the runner, and when a `start()` scope is disposed, a `session()` scope closes or an on-demand test scope closes. A process that attaches to outputs acquired by a host SHALL NOT run it. A binding that changes per suite or per test (`isolate`, `fresh` or a dependency on one) SHALL NOT declare `expect`: starting it SHALL fail with `isolation_unsupported`.

#### Scenario: Per-scope binding

- **WHEN** `expect` is set on a binding with `fresh: 'test'`
- **THEN** starting it fails with `isolation_unsupported`

#### Scenario: A worker attaches to a host

- **WHEN** test workers attach to the outputs of a host with `session(names, { outputs })`
- **THEN** they never call `expect.used`; only the host calls it, once, when it closes

#### Scenario: A standalone `use()`

- **WHEN** a test outside `tinfra test` requests a binding with `use()` and its scope closes
- **THEN** the check runs once at that point for the bindings the test requested and not for the others

#### Scenario: Programmatic session

- **WHEN** a scope from `start()` is disposed and its binding was not used
- **THEN** the disposal fails with `expectation_failed`
