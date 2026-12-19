## ADDED Requirements

### Requirement: Run a project outside a test runner

`Tinfra.run({ needs }, fn)` SHALL acquire `needs` and what they need, call `fn` with the typed `use` that tests without `needs` receive, return what `fn` returns and release everything afterwards, whether `fn` returned, threw or was aborted by `signal`, SIGINT or SIGTERM. Bindings outside `needs` SHALL be acquired only when `use` asks for them.

#### Scenario: The callback returns

- **WHEN** `run({ needs: ['api'] }, fn)` is called and `fn` returns a value
- **THEN** only `api` and its dependencies were acquired, the value is returned and they are released

#### Scenario: The callback throws

- **WHEN** `fn` throws
- **THEN** everything acquired is released and the same error is thrown

### Requirement: Keep a stack alive until stopped

`Tinfra.up({ needs })` SHALL acquire like `run` and return `use`, `stop()` and `[Symbol.asyncDispose]`. `stop()` SHALL release everything once; repeated calls SHALL return the same result. SIGINT or SIGTERM SHALL stop the stack and then end the process as the signal would have.

#### Scenario: Stopped twice

- **WHEN** `stop()` is called twice, or after `await using` disposed the handle
- **THEN** resources are released once and nothing fails
