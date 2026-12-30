## ADDED Requirements

### Requirement: Pass only a confirmed Vitest run

`tinfra test` with the Vitest runner SHALL pass only when Vitest reports success after its shutdown and its process exits 0. A value thrown by the run or the shutdown SHALL fail the command, whatever the value. If both fail, the command SHALL report both, the failure of the run first.

#### Scenario: An empty value is thrown

- **WHEN** a reporter or a shutdown step throws `undefined`, `null`, `false`, `0` or an empty string
- **THEN** the command fails and says what was thrown

#### Scenario: Vitest exits before reporting

- **WHEN** project code ends the Vitest process with code 0 before the result is reported
- **THEN** the command fails saying that Vitest exited before reporting its result, even if that code sent a message that imitates a passed result

#### Scenario: A very large error

- **WHEN** the run fails with an error message of about 1 MiB
- **THEN** the command fails with the message cut to at most 64 KiB, whatever its characters

#### Scenario: The run and the shutdown fail

- **WHEN** a test fails and a shutdown step also throws
- **THEN** the command reports the failed test run and then the shutdown error
