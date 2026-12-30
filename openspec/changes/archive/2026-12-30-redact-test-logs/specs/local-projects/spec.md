## ADDED Requirements

### Requirement: Keep the output of the test runner

With `--logs <dir>`, `tinfra test` SHALL also write what the test runner printed, standard output and error merged in the order it arrived and without terminal control sequences, to `<dir>/<run id>/test.log`, whether the tests passed, failed or were aborted. The console output SHALL NOT change. A resource named `test` SHALL write its log to `test_.log`. Without `--logs` nothing SHALL be recorded.

#### Scenario: A run prints output

- **WHEN** `tinfra test --logs logs` runs a test that prints lines
- **THEN** `logs/<run id>/test.log` holds those lines without colors and the console shows the same output as without `--logs`

### Requirement: Redact secrets in kept logs

`--redact <NAME>,...` SHALL be accepted only next to `--logs`, and each name SHALL be a valid environment variable name, or the usage is printed and nothing starts. Every file written to `<dir>/<run id>/`, the service and job logs and `test.log`, SHALL have the value of each named environment variable of the `tinfra` process replaced by `<NAME>`. A value SHALL NOT be written to any file, message or error. Without `--redact` no redaction SHALL run.

#### Scenario: A secret is printed by a service and by a test

- **WHEN** `tinfra test --logs logs --redact API_TOKEN` runs and `API_TOKEN` is printed by a service and a test
- **THEN** the value appears in no file of `logs/<run id>/` and `<API_TOKEN>` appears in the service log and in `test.log`, while the console shows the output as printed

#### Scenario: A redaction without a folder

- **WHEN** `tinfra test --redact TOKEN` runs without `--logs`
- **THEN** the command prints the usage and fails before starting anything

### Requirement: Match secrets safely

Redaction SHALL apply to the completed file or output, so a value split across two chunks of the stream is redacted. When one value contains another, the longer SHALL be replaced first. Values shorter than 8 characters, and unset variables, SHALL be skipped and their names reported as a warning. Only the literal value SHALL be matched, not encoded forms.

#### Scenario: A secret is split across chunks

- **WHEN** the test runner prints a secret in two writes
- **THEN** `test.log` shows `<NAME>` in its place

#### Scenario: A value is too short

- **WHEN** a named variable has fewer than 8 characters or is unset
- **THEN** a warning names the variable, not its value, and nothing is replaced for it
