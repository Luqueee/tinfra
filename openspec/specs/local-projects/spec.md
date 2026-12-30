## Purpose

Describe project configuration, generation and execution of local service projects. Evidence: `packages/tinfra/README.md`, `tests/projects/` and `packages/cli/test/commands/`.

The `tinfra` object is the supported configuration path. Evidence also includes `packages/cli/src/`, `packages/cli/test/commands/generated.test.ts`, `tests/projects/lifecycle/openapi.test.ts`, and ADRs `docs/decisions/0006-http-methods-and-parameters.md` and `0012-tinfra-object.md`. Other infrastructure capabilities are specified separately. ADR 0012's legacy-configuration transition is superseded by its removal in the implementation.

## Requirements

### Requirement: Configure local service projects

A project SHALL use a `tinfra` object to describe named bindings, optional source selections and direct process commands, and SHALL resolve service URL references within each run. Configuration is trusted executable code.

#### Scenario: Resolve a service dependency

- **WHEN** a service environment references another named service
- **THEN** the referenced service starts first and its run-specific URL is supplied to the dependent

#### Scenario: Validate a project

- **WHEN** configuration is not a `tinfra` object, a selected source binding does not exist, or a source-backed binding has an invalid name
- **THEN** loading or generation fails with a diagnostic; evaluating the configuration itself remains trusted code execution

#### Scenario: Register source adapters

- **WHEN** trusted configuration supplies third-party source adapters
- **THEN** each adapter must expose its kind, version, discovery and fingerprint functions, and duplicate kinds, including built-in kinds, are rejected

#### Scenario: Select a source

- **WHEN** a local project selects an Express, Fastify, Fiber, Gin or registered custom source
- **THEN** discovery uses that adapter; an unknown kind or a service with no selected operations fails with a diagnostic

### Requirement: Wait for local services

The runtime SHALL start direct child commands in their own process group and learn the loopback URL either from a `TINFRA_READY http://127.0.0.1:<port>` announcement or, when any element of `command` or any string value of `env` contains the placeholder `{port}`, from a free loopback port the runtime chose and substituted for every `{port}`. It SHALL require the configured HTTP readiness check to succeed before starting dependents.

#### Scenario: Wait for readiness

- **WHEN** a process announces its loopback URL but its configured HTTP check has not succeeded
- **THEN** dependents do not start yet

#### Scenario: A port handed over as an argument

- **WHEN** a service declares `command: ['uvicorn', 'app:app', '--port', '{port}']`
- **THEN** the process starts with a free loopback port in place of `{port}`, no announcement is needed and the `url` output is `http://127.0.0.1:<that port>` once the readiness check succeeds

#### Scenario: A port handed over in the environment

- **WHEN** a service declares `env: { PORT: '{port}' }`
- **THEN** the process receives that port in `PORT` and the `url` output is built from it

#### Scenario: Release a process

- **WHEN** a scoped environment is released
- **THEN** the runtime stops the child and the processes in its group, whatever language they run; it does not claim ownership of processes that left the group or recovery after host failure

#### Scenario: A descendant keeps the output open

- **WHEN** a service is released while a process it started still holds its output open
- **THEN** the release stops the group and closes the output, so the descendant cannot keep the Tinfra process from exiting

#### Scenario: A launcher starts the real server

- **WHEN** the command is a launcher such as `npm run start`, `make run` or `./gradlew bootRun` that starts the server as a child
- **THEN** releasing the service stops the server too

#### Scenario: Run a direct process

- **WHEN** a service process is configured
- **THEN** its command is an executable and argument array, its working directory is resolved against the project root, and service environment references are resolved per run

### Requirement: Generate and check project clients

`tinfra generate` SHALL prepare configured source-backed binding contracts without starting services. `tinfra generate --check` SHALL regenerate in memory and report missing or stale generated files without writing them, including configured OpenAPI files.

#### Scenario: Check a project in CI

- **WHEN** a project's generated client file is missing or stale
- **THEN** check mode fails and lists the affected files without rewriting them

#### Scenario: Generate a source-backed binding

- **WHEN** a `tinfra` object binding declares a source
- **THEN** generation writes `.tinfra/<name>/contract.ts` and any configured OpenAPI output, and check mode reports either path if missing or stale without writing; discovery caches are separate from generated artifacts

#### Scenario: Protect an OpenAPI output

- **WHEN** a configured OpenAPI output is outside the project, is a symbolic link, or an existing file lacks the generated-by-Tinfra header
- **THEN** generation refuses it rather than overwriting a handwritten or external file; output directories that resolve through symbolic links are rejected on write

#### Scenario: Cache source discovery

- **WHEN** an adapter provides a usable source fingerprint and the source has not changed
- **THEN** generation may reuse its discovery cache; an adapter can disable caching by returning `undefined`

### Requirement: Execute a project

`tinfra test` SHALL host the project's resources once rather than once per worker, pass their outputs to the runner and release the host after execution. Programmatic execution SHALL use the project operations that `tinfra` exports, without needing `@tinfra/cli`.

#### Scenario: Use a generated client in a project test

- **WHEN** a source-backed service binding supplies its generated contract and a test requests that binding
- **THEN** the fixture provides a typed HTTP client whose response validation follows the HTTP adapter contract

#### Scenario: Invoke project commands programmatically

- **WHEN** a caller uses `generateProjects`, `checkProjects` or `testProjects` from `tinfra`
- **THEN** `generateProjects` and `checkProjects` accept the documented source-binding selection, working directory and cancellation options, and `testProjects` accepts working directory, runner and cancellation options

#### Scenario: Report programmatic generation and drift

- **WHEN** `generateProjects` or `checkProjects` is called
- **THEN** it returns generated paths or stale paths per source binding respectively; `checkProjects` returns drift rather than throwing merely because files are stale

#### Scenario: Report CLI drift

- **WHEN** `tinfra generate --check` finds missing or changed artifacts
- **THEN** the CLI fails with the affected paths and an instruction to run generation; when none are stale it reports the project as up to date

#### Scenario: Run an object-based project

- **WHEN** `tinfra test` loads a `tinfra` object
- **THEN** it hosts the resources once, passes their outputs to the selected runner, defaults to Vitest, supports `--runner=node:test` and `--runner=bun:test`, and closes the host after execution

#### Scenario: Cancel programmatic execution

- **WHEN** an `AbortSignal` is supplied to a programmatic command
- **THEN** it is propagated to discovery and execution, and aborted source-binding iteration stops rather than starting the next binding

### Requirement: CLI command selection

The CLI SHALL accept `generate`, `test`, `introspect` and `compose` with their supported arguments and reject invalid command forms with usage guidance.

#### Scenario: Reject an unsupported option

- **WHEN** a command receives an unsupported runner, a misplaced `--check`, a misplaced `--only` or an invalid number of names
- **THEN** it fails with usage guidance rather than silently selecting another command

#### Scenario: Ask for help

- **WHEN** `--help` or `-h` appears in any position
- **THEN** the CLI prints the usage on standard output and exits 0 without loading the configuration or starting any resource

#### Scenario: An option that does not exist

- **WHEN** an argument that starts with `-` is neither a known flag nor the value of one
- **THEN** the CLI fails naming it, with the usage, instead of taking it as a file filter or a name

#### Scenario: Select a binding or runner

- **WHEN** the caller runs `tinfra generate [name]` or `tinfra generate --check [name]`
- **THEN** the optional name selects a source binding; `tinfra test` accepts no project name and may select `--runner=vitest`, `--runner=node:test` or `--runner=bun:test`

#### Scenario: Select the test files

- **WHEN** the caller runs `tinfra test [--runner=...] <file>...`, or calls `testProjects` with `files`
- **THEN** only those files or name filters run (Vitest filters, or `node --test` or `bun test` files), and without files every test file runs

### Requirement: Select the resources a test run acquires

`tinfra test` SHALL host only inferred or explicitly requested bindings and their dependencies by default. `testing({ inferNeeds: false })` SHALL disable analysis and host all resources. `--only=<binding>[,<binding>...]` (`testProjects` option `only`) SHALL override either selection. Unknown names SHALL fail before acquisition. Requests for unhosted resources SHALL fail with `missing_resource` naming the resource.

#### Scenario: Host a subset

- **WHEN** the caller runs `tinfra test --only=api` and `api` depends on `db` while `cache` is unrelated
- **THEN** `api` and `db` are acquired, `cache` is not started, and all are released when the run ends

#### Scenario: A test needs a resource that was not selected

- **WHEN** a test needs `cache` and the run was started with `--only=api`
- **THEN** the test fails with a `missing_resource` error naming `cache`

#### Scenario: Reject an unknown name

- **WHEN** the caller runs `tinfra test --only=missing`
- **THEN** it fails with an `unknown_binding` error before acquiring any resource

#### Scenario: Default selection

- **WHEN** a managed run has no explicit selection or project setting and only its selected test files request `api`
- **THEN** the host starts `api` and its dependencies, not unrelated resources

#### Scenario: Disable inference

- **WHEN** the caller runs `tinfra test` without `--only` and the project sets `testing({ inferNeeds: false })`
- **THEN** every declared resource is acquired

#### Scenario: Infer the resources of selected files

- **WHEN** the project uses the default settings and a selected Tinfra test destructures `{ api, sql: db }` in its callback without an explicit `needs` array
- **THEN** the callback receives `api` and `sql`, and the CLI hosts their dependencies but does not host unrelated resources

#### Scenario: Same-file registrations

- **WHEN** a selected file declares a managed test directly using its imported runner adapter
- **THEN** the CLI analyzes its inline callback or literal selection without executing the file; importing a prebuilt test function is not a request to host all resources

#### Scenario: Reject dynamic argument keys

- **WHEN** an inferred callback uses a rest or computed property in its binding pattern
- **THEN** the CLI reports the unsupported declaration rather than guessing which resources to host

### Requirement: Add a project to the configuration

`tinfra add <path>` SHALL read the project at `<path>` without running any project code, report what it recognizes with the files that are the evidence and how sure it is, and declare it in `tinfra.config.ts` after the developer confirms. A project that is not a runnable service, such as a library or a plugin module, SHALL be reported as such and declared as nothing. It SHALL change no file when it recognizes nothing, and SHALL say so.

#### Scenario: A service is recognized

- **WHEN** a developer runs `tinfra add services/billing` on a folder with a Go module and a Dockerfile
- **THEN** the report names how it would start, with the files that support it, and asks before writing

#### Scenario: A single-project repository

- **WHEN** a developer runs `tinfra add .` in a repository that holds one project
- **THEN** that project is the one reported and declared

#### Scenario: Not a service

- **WHEN** the path holds a library or a module that is loaded by another program
- **THEN** the report says it is not a runnable service and no file changes

#### Scenario: Not interactive

- **WHEN** `tinfra add <path> --yes` runs
- **THEN** it declares what it recognizes with high or medium confidence without asking

### Requirement: Choose how to start by what the project declares

`tinfra add` SHALL choose how to start a project by how much the project itself declares: a Dockerfile, then the language manifest. It SHALL show the way it did not choose, and `--run=local` or `--run=container` SHALL pick another. It SHALL NOT pick among several Dockerfiles by their names.

#### Scenario: A Dockerfile and a package manifest

- **WHEN** a folder has a Dockerfile and a `package.json`
- **THEN** the report chooses the Dockerfile, shows the script it did not choose and names the flag that picks it

#### Scenario: A Compose service

- **WHEN** the project also has a Compose file that declares it
- **THEN** the report shows it with the `tinfra compose` command that imports it, and `add` neither chooses nor imports it

#### Scenario: Several Dockerfiles

- **WHEN** a folder has `Dockerfile.dev` and `Dockerfile.prod`
- **THEN** the report lists both and asks which

### Requirement: Report the port honestly

`tinfra add` SHALL hand Tinfra's port to the server only when the evidence says how the server takes it. Several port-like settings SHALL be listed with their defaults and none chosen by name; a port a script fixes SHALL be reported as fixed; with no evidence the binding SHALL start the process with no port. It SHALL never use a guessed HTTP path, and a binding with no decided port SHALL NOT be written by `--yes`.

#### Scenario: Several port settings

- **WHEN** a Go configuration declares a `PORT` of a database and a `BASE_PORT` of the server
- **THEN** both are listed with their defaults and the choice is left to the developer

#### Scenario: A script fixes its port

- **WHEN** the start script sets the port inside a shell command
- **THEN** the report says the port is fixed by the script and offers the command it runs

#### Scenario: No port evidence

- **WHEN** nothing says how the server takes its port
- **THEN** the binding is started with no port and is ready once it stays alive

### Requirement: Declare into an existing project file

When `tinfra.config.ts` already exists, `tinfra add` SHALL add the new binding to its default-exported `tinfra` chain, keeping every existing binding and the rest of the file unchanged. It SHALL NOT replace a binding that already has the same name; it SHALL choose another name (a numeric suffix) and say so, including when the same project is added again. When the file does not have a recognizable shape it SHALL change nothing and print the binding to add.

#### Scenario: Add to an existing chain

- **WHEN** `tinfra.config.ts` exports `tinfra.use(docker()).bind('db', postgres())` and `add` recognizes an API
- **THEN** the file keeps `use` and `db` as they were and gains a `bind('api', …)` in the same chain, with the imports it needs

#### Scenario: The name is taken

- **WHEN** a binding named `api` already exists and `add` recognizes another API
- **THEN** the new binding gets a different name and the report names it

#### Scenario: The file has no recognizable shape

- **WHEN** the default export is not a `tinfra` chain the command can extend
- **THEN** the file is unchanged and the binding to add is printed

### Requirement: Preview add writes and offer an environment template

Before writing, `tinfra add` SHALL preview the affected files in the invocation directory. After writing the binding it SHALL create `.env.example` with blank values for detected required variables not supplied by Tinfra if neither `.env` nor `.env.example` exists. It SHALL NOT write to `.env` or load `.env.example`.

#### Scenario: An existing template lacks required names

- **WHEN** `.env.example` exists in the invocation directory and lacks required names
- **THEN** `add` offers to append only the missing names and preserves all existing content; `--yes` leaves the existing template untouched

#### Scenario: Add inspects a nested project

- **WHEN** `tinfra add services/billing` creates a template
- **THEN** it writes `.env.example` next to `tinfra.config.ts`, not in `services/billing`

### Requirement: Run a service without a port

A service SHALL accept `ready: { type: 'started' }` for a process that never listens, such as a background worker. It SHALL be ready once its process has stayed alive for the settling time (default 1 second), SHALL have no `url` output, and SHALL fail with its exit status if the process exits first.

#### Scenario: A worker stays up

- **WHEN** a background worker declares `ready: { type: 'started' }` and keeps running
- **THEN** it is ready after the settling time and dependents may start

#### Scenario: A worker exits early

- **WHEN** the process exits before the settling time has passed
- **THEN** the service fails naming its exit status

### Requirement: Read a service's output

Every service and job SHALL record the lines it prints on standard output and error in a file owned by the session, expose it as the `log` output, and remove it when the resource is released. `logs(outputs)` SHALL read it for a test.

#### Scenario: Wait for a line

- **WHEN** a test calls `logs(binding).waitFor(pattern)`
- **THEN** it resolves with the first matching line, whether already printed or printed later, and rejects after the timeout with the end of the log

#### Scenario: Keep the observer and the error output

- **WHEN** a service has an `observe.output` callback
- **THEN** the callback still receives every line; without one, error output still reaches this process's own

### Requirement: Order resources without passing a value

A service, job or container SHALL accept `dependsOn`, a list of handles or resources that must be ready first. Planning, selection and scoping SHALL treat them as dependencies like references, and reject an unknown target or a loop.

#### Scenario: Wait for a resource whose outputs are not read

- **WHEN** a service lists another binding in `dependsOn`
- **THEN** that binding is acquired and ready first, and `--only` hosts it together with the service

#### Scenario: Share settings between services

- **WHEN** `serviceWith` fixes `cwd`, `env`, `observe` or `dependsOn`
- **THEN** every service it creates uses them, merged under the service's own `env` and appended to its own `dependsOn`

### Requirement: Run a command to completion

`job` SHALL run a command once when the session starts it, be ready when it exits 0, fail the session otherwise with the exit status and the end of its output, and let dependents start only after it succeeds.

#### Scenario: A failing job

- **WHEN** a job exits with a non-zero code
- **THEN** the session fails with that resource's id, and resources that depend on it are not started

### Requirement: Reserve a port before its user starts

`port` SHALL choose a free loopback port as the resource's `port` output. A service SHALL accept `ref(port, 'port')` as its `port` for HTTP or TCP readiness, check it is free before starting, and not receive it as a variable of its own.

#### Scenario: A port needed by an earlier resource

- **WHEN** one resource reads `ref(port, 'port')` and starts before the service that listens on it
- **THEN** both see the same number and the service listens and is probed on it

### Requirement: Apply the project's Vitest configuration

When the project directory has a `vitest.config.*`, `tinfra test` with the Vitest runner SHALL load it, so its `include`, timeouts and plugins apply, while Tinfra's own settings (root, resource outputs, dependency inference) take precedence. A `vite.config.*` SHALL NOT be read as test configuration.

#### Scenario: Keep other test files out

- **WHEN** the project has a `vitest.config.*` whose `include` lists some directories and a nested project has other test files
- **THEN** only the included files run

#### Scenario: No configuration file

- **WHEN** the project has no `vitest.config.*`
- **THEN** Vitest runs with its defaults, as before

### Requirement: Cancel Vitest before closing hosted resources

On cancellation, `tinfra test` SHALL stop the Vitest runner, with or without resource inference, and SHALL wait for its shutdown before releasing resources. If execution and cleanup both fail, the reported failure SHALL preserve both causes.

#### Scenario: The caller cancels an active test

- **WHEN** the caller aborts while a Vitest test is running against hosted resources
- **THEN** Tinfra shuts down the runner, releases the host, and fails the command with the cancellation reason rather than reporting success

#### Scenario: Cleanup fails after execution fails

- **WHEN** the test execution and host cleanup both fail
- **THEN** Tinfra reports both failures

### Requirement: Include directly registered tests in resource inference

Tinfra SHALL apply the inference rules to direct `t.test(runner)(...)` registrations, including explicit `needs` and supported inline destructuring.

#### Scenario: A direct registration needs a binding

- **WHEN** a selected direct registration declares or infers a binding while inference is enabled
- **THEN** Tinfra hosts the binding and passes it to the test as for a registration through a local variable

### Requirement: Share project operations across terminal and programmatic callers

`tinfra` SHALL export Promise-based project operations (inspect, plan and write a setup, add, generate, check, web discovery, introspect, compose, doctor, clean, components and test) that the CLI also uses. Callers SHALL receive structured results, failures and events without installing the CLI, parsing terminal text or changing the process exit status. Trust, consent, cancellation and ownership rules SHALL apply to both.

#### Scenario: Check generated outputs from either surface

- **WHEN** a CLI command and a programmatic caller check the same projects and output root
- **THEN** the same operation returns the same drift and unknown paths without writing files or starting resources; each caller presents the outcome independently

#### Scenario: Run a command in the terminal

- **WHEN** the CLI invokes a shared project operation
- **THEN** it translates the result at the terminal boundary and preserves the command's outcome, output semantics and exit status

#### Scenario: Run and cancel the same tests programmatically

- **WHEN** a caller uses the same runner, filters and signal without invoking the CLI
- **THEN** resource selection, startup, inference, runner cancellation and teardown follow the same rules as the command, and runner and cleanup failures are both preserved

#### Scenario: Configure a project without starting it

- **WHEN** a caller inspects a project or plans its setup
- **THEN** it receives bounded evidence and the proposed action without project execution, browser observation or writes until an explicit permitted operation is invoked

### Requirement: Run a service on a Unix socket

A service SHALL accept `ready: { type: 'socket', path }` for a process that listens on a Unix domain socket. It SHALL be ready once a connection to `path` succeeds and SHALL expose the resolved path as its `socket` output.

#### Scenario: The socket accepts connections

- **WHEN** a service declares `ready: { type: 'socket', path }` and its process starts listening on `path`
- **THEN** the service is ready and `socket` is `path`

#### Scenario: The process exits before the socket exists

- **WHEN** the process exits before the socket accepts a connection
- **THEN** the service fails naming its exit status

### Requirement: Give a service a private directory and files

A service with socket readiness SHALL accept `files`, written before the process starts into a directory created for that run, and SHALL replace `{dir}` with that directory in `command`, `env`, file contents and the socket path. Files SHALL be readable only by their owner and a name that leaves the directory SHALL be refused. The directory SHALL be removed when the service is released and when starting it fails.

#### Scenario: A daemon with a configuration file

- **WHEN** a service declares `files: { 'host.json': … }` and a command naming `{dir}/host.json`
- **THEN** the file exists before the process starts

#### Scenario: Release removes the directory

- **WHEN** the service is released
- **THEN** its process is stopped and its private directory no longer exists

#### Scenario: Files without a socket

- **WHEN** a service declares `files` with `started`, `http` or `tcp` readiness
- **THEN** declaring it fails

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

### Requirement: Keep the output of the test runner

With `--logs <dir>`, `tinfra test` SHALL also write what the test runner printed, standard output and error merged in the order it arrived and without terminal control sequences, to `<dir>/<run id>/test.log`, whether the tests passed, failed or were aborted. The console output SHALL NOT change. A resource named `test` SHALL write its log to `test_.log`. Without `--logs` nothing SHALL be recorded.

#### Scenario: A run prints output

- **WHEN** `tinfra test --logs logs` runs a test that prints lines
- **THEN** `logs/<run id>/test.log` holds those lines without colors and the console shows the same output as without `--logs`

### Requirement: Redact secrets in kept logs

`--redact <NAME>,...` SHALL be accepted only next to `--logs`, and each name SHALL be a valid environment variable name, or the usage is printed and nothing starts. Every file written to `<dir>/<run id>/` SHALL have each literal value of 8 characters or more of a named environment variable of the `tinfra` process replaced by `<NAME>`. No warning or error SHALL show a value. Console output is not redacted. Without `--redact` no redaction SHALL run.

#### Scenario: A secret is printed by a service and by a test

- **WHEN** `tinfra test --logs logs --redact API_TOKEN` runs and `API_TOKEN`, a value of 8 characters or more, is printed by a service and a test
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

### Requirement: Run a project's tests with Bun

`tinfra test` SHALL accept `--runner=bun:test`, as SHALL the `runner` option of `testProjects`. It SHALL host the resources once, start `bun test --isolate` so each file has its own module registry, hand the outputs over through `TINFRA_OUTPUTS`, fail when `bun test` fails and close the host afterwards. Files and name filters SHALL be passed to `bun test`, and needs inference SHALL plan the same files.

#### Scenario: Run the tests with Bun

- **WHEN** the caller runs `tinfra test --runner=bun:test` in a project whose tests use `bunTest`
- **THEN** the resources start once, every file attaches to them, and the command succeeds when `bun test` does and fails otherwise, naming its exit code

#### Scenario: Bun is not installed

- **WHEN** `tinfra test --runner=bun:test` runs where no `bun` executable is on the `PATH`
- **THEN** it fails before acquiring any resource, saying that Bun is required for this runner

#### Scenario: Select Bun test files

- **WHEN** the caller runs `tinfra test --runner=bun:test` with or without files
- **THEN** without files every file that `bun test` discovers runs, and with files or filters only those run

#### Scenario: Reject an unknown runner

- **WHEN** a caller passes a runner other than `vitest`, `node:test` or `bun:test`
- **THEN** the CLI fails with usage guidance that lists the three runners

### Requirement: One launcher for process test runners

`node --test` and `bun test` SHALL be launched by one shared implementation; each runner only declares its command, arguments, default file patterns, how it loads the inferred needs and which executable must be on the `PATH`.

#### Scenario: Both process runners receive the outputs

- **WHEN** `tinfra test` runs with `--runner=node:test` or `--runner=bun:test`
- **THEN** the same launcher starts the runner's command over the planned files with `TINFRA_OUTPUTS` set

### Requirement: Prepare exactly the declared components

`tinfra cache pull` SHALL provision the components a given file exports, or else those of the project's bindings (all, or the `--only` ones with their dependencies), each equal component once, without running providers, migrations, tests or server entries. Unknown bindings and components that one `components.lock` cannot tell apart MUST fail before transfer. `cache list`, `verify`, `remove` and `prune` SHALL NOT load project configuration.

#### Scenario: Preload CI for a selected service

- **WHEN** a selected service depends on two bindings sharing a component and an unrelated binding uses another component
- **THEN** only the shared component is provisioned once and a later offline acquisition of the selected graph needs no component network access

### Requirement: Present the same operations on the command line

The CLI SHALL map `component {build,lock,verify,pack}` and `cache {list,pull,verify,remove,prune}` to SDK operations. It MUST reject invalid or ambiguous operands with guidance, keep container cleanup in `clean`, report the id and file of each download as it starts, follow `cli-output`, and propagate interruption and offline policy (`cache pull --offline`).

#### Scenario: Prepare and inspect a local archive

- **WHEN** a developer locks, builds, verifies and packs a local component with the CLI
- **THEN** the archive and digests match those obtained with the SDK or Kit on the same inputs and no publication occurs

#### Scenario: Diagnose an invalid cache

- **WHEN** `tinfra cache verify` detects a corrupt entry without a terminal
- **THEN** it exits unsuccessfully with plain diagnostics identifying the entry and the reason, and it neither downloads nor deletes anything

#### Scenario: Explicit maintenance

- **WHEN** a user lists entries, removes a specific digest and runs `tinfra cache prune --older-than 30`
- **THEN** the CLI reports the same removed and protected entries as the programmatic operations on equivalent stores

### Requirement: Pass only a confirmed Vitest run

`tinfra test` with the Vitest runner SHALL pass only when Vitest reports success after its shutdown and its process exits 0. A value thrown by the run or the shutdown SHALL fail the command, whatever the value. If both fail, the error of the command SHALL hold both, the failure of the run first.

#### Scenario: An empty value is thrown

- **WHEN** a reporter or a shutdown step throws `undefined`, `null`, `false`, `0` or an empty string
- **THEN** the command fails and says what was thrown

#### Scenario: Vitest exits before reporting

- **WHEN** project code ends the Vitest process with code 0 before the result is reported
- **THEN** the command fails saying that Vitest exited before reporting its result, even if that code sent a message that imitates a passed result

#### Scenario: A very large error

- **WHEN** Vitest itself, not a test, fails to run or to shut down with an error message of about 1 MiB
- **THEN** the command fails with the message cut to at most 64 KiB, whatever its characters; the output that Vitest prints is not cut

#### Scenario: The run and the shutdown fail

- **WHEN** a test fails and a shutdown step also throws
- **THEN** the error of the command holds the failed test run and then the shutdown error
