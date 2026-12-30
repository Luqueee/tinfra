## ADDED Requirements

### Requirement: Look up the executables a service declares

A process service MAY declare `requires`, a list of `{ bin, hint? }`. Each `bin` SHALL be looked up in the `PATH` the service would get: its `env.PATH` when that is a literal string, otherwise the `PATH` of the Tinfra process. A match SHALL be a regular file the process may execute.

#### Scenario: A service sets its own PATH

- **WHEN** a service sets `env.PATH` to a literal value
- **THEN** its executables are looked up in that value and not in the `PATH` of the Tinfra process

#### Scenario: The PATH is computed from other resources

- **WHEN** `env.PATH` of a service is a reference or template, unknown before the resources start
- **THEN** its executables are looked up in the `PATH` of the Tinfra process

#### Scenario: A path is declared

- **WHEN** `bin` contains a path separator, such as `./bin/tool`
- **THEN** the file is looked up as a path relative to the `cwd` of the service, not through `PATH`

#### Scenario: Windows extensions

- **WHEN** the platform is Windows
- **THEN** each name in `PATHEXT` is also tried after the name

### Requirement: Fail early when a declared executable is missing

Before any resource of a session starts, the `requires` of every service that is going to start SHALL be checked. When any executable is missing, the session SHALL fail without acquiring or spawning anything, with a `TinfraError` with code `missing_binary` that lists every missing executable with its service and `hint`.

#### Scenario: Every executable is found

- **WHEN** a session starts a service whose `requires` are all on its `PATH`
- **THEN** the session starts normally

#### Scenario: Executables are missing

- **WHEN** a session starts bindings that declare several missing executables
- **THEN** no resource is acquired and no process is spawned, and the failure names each service and executable with its `hint`

### Requirement: Check the host executables without starting anything

`tinfra doctor [--only=<binding>,...]` SHALL run only the `requires` check for every binding of the project, or for the selected bindings and what they need, without acquiring or spawning anything. It SHALL print one line `✗ <binding> needs \`<bin>\` in PATH → <hint>`for each missing executable (without`→ <hint>` when there is none) and exit with a non-zero status, and otherwise print a short confirmation and exit with status 0. It SHALL refuse names and the options of other commands.

#### Scenario: An executable is missing

- **WHEN** `tinfra doctor` runs and a service requires an executable that is not on its `PATH`
- **THEN** a line names the binding, the executable and the hint, nothing is started and the status is non-zero

#### Scenario: Nothing is missing

- **WHEN** `tinfra doctor --only=api` runs and `api` and what it needs have no missing executable
- **THEN** the command confirms it and exits with status 0
