## ADDED Requirements

### Requirement: Keep the service logs of a test run

`tinfra test --logs <dir>` SHALL copy the log of every service and job of the run to `<dir>/<run id>/<name>.log` when the session closes, whether the tests passed, failed or were aborted, and before the logs are removed. The run id SHALL be a sortable UTC timestamp such as `20261217-154501`. A relative `<dir>` SHALL resolve against the project directory. Without `--logs` nothing SHALL be kept.

#### Scenario: A run passes

- **WHEN** `tinfra test --logs logs` passes
- **THEN** `logs/<run id>/<service>.log` holds the output of each service

#### Scenario: A run fails

- **WHEN** `tinfra test --logs logs` fails
- **THEN** the logs are kept and the command still fails

#### Scenario: The flag is not given

- **WHEN** `tinfra test` runs without `--logs`
- **THEN** no log is kept

### Requirement: Limit the kept test run logs

After copying, only the newest `--keep-logs <n>` runs (default 10, a positive integer) SHALL remain in `<dir>`, and only directories named like a run id SHALL be removed. `--keep-logs` without `--logs` SHALL be refused. Unless redaction is requested, logs are kept as the services printed them and may contain secrets.

#### Scenario: Older runs are pruned

- **WHEN** `<dir>` holds more run directories than `--keep-logs`
- **THEN** the oldest run directories are removed and other files and folders in `<dir>` are untouched

#### Scenario: A count without a folder

- **WHEN** `tinfra test --keep-logs 3` runs without `--logs`
- **THEN** the command prints the usage and fails before starting anything
