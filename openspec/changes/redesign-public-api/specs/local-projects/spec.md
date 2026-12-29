# Proposed 1.0 delta: managed execution ([D03–D04, pending P05](../../plan.md), ADRs 0012, 0024)

## MODIFIED Requirements

### Requirement: Wait for local services

`service` SHALL launch direct commands in their own process group. For HTTP or TCP it SHALL accept an explicit `listen` declaration, a port argument or a loopback `TINFRA_READY` announcement. A configured readiness check must succeed before dependents start. No shell is implicit. Preserve portless `started`, Unix socket readiness and private file handling.

#### Scenario: Wait for readiness

- **WHEN** an application announces its address but the HTTP probe has not succeeded
- **THEN** dependent services wait; an announcement alone is not a successful health check

#### Scenario: A port handed over as an argument

- **WHEN** the command uses `['uvicorn', 'app:app', '--port', '{port}']`
- **THEN** it receives the selected loopback port and exposes its URL after readiness without needing an announcement

#### Scenario: A port handed over in the environment

- **WHEN** the service declares `listen: { env: 'PORT' }`
- **THEN** the runtime allocates a free loopback port and supplies it to `PORT`, without rewriting arbitrary environment strings or resolved secrets

#### Scenario: Fixed and conflicting listen settings

- **WHEN** `listen.port` specifies 8080 with or without `listen.env`
- **THEN** the runtime checks and probes 8080 and injects it only if the variable is named; a conflicting explicit variable, incompatible port mode or invalid port fails before spawn

#### Scenario: Release a process

- **WHEN** an environment is released
- **THEN** the owned child and its process group are stopped gracefully before force is used, without claiming descendants that left the group

#### Scenario: A descendant keeps the output open

- **WHEN** a descendant holds the output pipe after scope exit
- **THEN** release closes the pipe so the descendant cannot prevent Tinfra from exiting

#### Scenario: A launcher starts the real server

- **WHEN** the command is `npm run start`, `make run` or another launcher that starts a server in the group
- **THEN** teardown stops the actual server too

#### Scenario: Run a direct process

- **WHEN** the project declares an executable and argument array with a relative working directory and symbolic environment
- **THEN** the directory resolves against the project root and the inputs resolve in the instance's scope before spawning

### Requirement: Order resources without passing a value

`dependsOn` SHALL work on services, jobs, generic containers and specialized resource factories. A `ref` or a reference in `template` SHALL imply the same readiness, selection and scope edge while also supplying a value. Planning SHALL reject unknown targets or cycles and shall not require the author to restate a reference as an ordering edge.

#### Scenario: Wait for a resource whose outputs are not read

- **WHEN** a service or container depends on a seed job without consuming a value
- **THEN** selecting the dependent includes the job and waits for its successful exit; nonzero exit prevents the dependent from starting

#### Scenario: Share settings between services

- **WHEN** `serviceWith` provides shared `cwd`, `env`, `observe` or `dependsOn`
- **THEN** local settings override the defaults, environment keys merge and ordering dependencies accumulate

#### Scenario: Resolve a template within a private scope

- **WHEN** a service uses a template containing two references, one to a test-local endpoint
- **THEN** both prerequisites are ready before resolution and the service receives its own scope's values, never a stringified pending reference or another test's address

### Requirement: Run a command to completion

`job` SHALL run once per effective scope when requested, become ready only on exit zero and surface failures with its name, exit status and bounded safe output. A job is explicit application work, not an automatic migration hook. A job accessing a per-test database SHALL run against that copy, not the shared template.

#### Scenario: A failing job

- **WHEN** a job exits nonzero
- **THEN** the dependent does not start, the scope fails and Tinfra does not rerun the command automatically

#### Scenario: Two dependents need the same seed

- **WHEN** two services in one scope require the same job node
- **THEN** acquisition runs the job once in that scope, without deducing that other arbitrary commands have equivalent effects

### Requirement: Reserve a port before its user starts

`port()` SHALL supply a free loopback port for earlier declarations. A service SHALL accept a port-valued reference as `listen.port`, check availability again just before startup and not treat that reference as an environment variable unless explicitly requested. Choosing a number does not reserve the operating-system socket until bind.

#### Scenario: A port needed by an earlier resource

- **WHEN** an earlier resource uses `ref(gatewayPort, 'port')` and the listener later selects that port
- **THEN** they use the same number without a circular readiness dependency and a collision is reported rather than silently switching ports

#### Scenario: A URL is not a port

- **WHEN** a statically known URL reference is supplied as a listening port
- **THEN** TypeScript rejects it and equivalent invalid dynamic input fails before spawn

### Requirement: Execute a project

`tinfra test` SHALL host one incremental infrastructure session per managed run, serve authorized requests on demand and release shared resources at run end. Launcher and SDK SHALL use one engine. Workers instantiate local values, clients and shorter scopes from re-imported configuration. Only authorized serializable outputs, endpoint descriptions and coordination data cross the boundary; never proxy controllers or live transports.

#### Scenario: Use a generated client in a project test

- **WHEN** a source-backed binding uses its generated contract and the test requests the binding
- **THEN** the worker supplies a typed client using the same validation and operation surface as the manual client, without receiving a live client from the host

#### Scenario: Invoke project commands programmatically

- **WHEN** a caller uses the SDK counterparts of CLI commands through the reviewed project entry
- **THEN** `generateProjects` and `checkProjects` accept source selection, working directory and cancellation, and `testProjects` accepts working directory, runner and cancellation options without requiring the CLI

#### Scenario: Report programmatic generation and drift

- **WHEN** `generateProjects` or `checkProjects` is called
- **THEN** it returns generated paths or stale paths per source binding respectively; drift alone is not an exception in `checkProjects`

#### Scenario: Report CLI drift

- **WHEN** `tinfra generate --check` finds missing or changed artifacts
- **THEN** it fails naming affected paths and how to regenerate them, without writing; an unchanged project is reported up to date

#### Scenario: Run an object-based project

- **WHEN** a managed run uses the default Vitest integration, `--runner=node:test` or `--runner=bun:test` with two workers
- **THEN** it starts only one host, shares each requested session resource until run completion, keeps private resources local, and closes the host after execution even on failure

#### Scenario: Cancel programmatic execution

- **WHEN** a programmatic command is aborted
- **THEN** discovery and execution observe cancellation, later bindings are not started, shared acquisitions are interrupted on run cancellation and cleanup retains its own deadline

### Requirement: Select the resources a test run acquires

Selection SHALL be driven by the tests that actually run. Inferred first-parameter keys, explicit `needs` and dynamic `get` SHALL converge on the same authorization, graph and scoped acquisition mechanism. No Tinfra file pre-analysis, callback rewriting, temporary loader or runner transform SHALL be required for fixture selection. An explicit `--only` or SDK `only` restriction SHALL NOT be bypassed by any of these paths. Unknown names SHALL be rejected before acquiring the invalid selection.

#### Scenario: Host a subset

- **WHEN** `--only=api` permits `api`, it needs `db` and a test asks for `api`
- **THEN** the host makes the selected closure available once without acquiring unrelated `cache`

#### Scenario: A test needs a resource that was not selected

- **WHEN** a test asks for `cache` outside the permitted selection, including via `get`
- **THEN** it fails with `missing_resource` naming `cache` before that resource is started

#### Scenario: Reject an unknown name

- **WHEN** `--only=missing` names no binding
- **THEN** it fails with `unknown_binding` before starting resources

#### Scenario: Default selection

- **WHEN** one runnable test requests `api` and only skipped, filtered or unexecuted tests name `cache`
- **THEN** no `cache` is acquired absent an explicit startup request, even if its name appears in a loaded test file

#### Scenario: Infer the resources of selected files

- **WHEN** a selected file registers a callback imported from a helper and the original signature destructures `{ api, sql: db }`
- **THEN** runtime selection requests `api` and `sql` and their prerequisites without reading the helper's source file to plan acquisition

#### Scenario: Reject dynamic argument keys

- **WHEN** rest or computed keys prevent reliable inference
- **THEN** the error points to the registration and requests `needs`; no fallback hosts the entire project

### Requirement: Apply the project's Vitest configuration

`tinfra test` with Vitest SHALL keep `vitest.config.*` includes, timeouts and plugins, preserving Tinfra's root and run connection without a fixture transform. `vite.config.*` SHALL NOT substitute for test configuration.

#### Scenario: Keep other test files out

- **WHEN** configured includes omit a nested project
- **THEN** its files do not run and names used exclusively in them trigger no acquisitions

#### Scenario: No configuration file

- **WHEN** the project has no Vitest configuration
- **THEN** native defaults remain in effect

## ADDED Requirements

### Requirement: Resolve generated clients after source planning

Project commands SHALL load the same source declarations on a clean checkout and on subsequent runs. `test --generate` SHALL complete generation before acquisition or loading generated clients. Ordinary managed tests SHALL check freshness without generating. Neither path SHALL require rewriting the configuration, registering an untyped placeholder or evaluating an obsolete generated client to discover its source.

#### Scenario: Start with no client artifacts

- **WHEN** `tinfra test --generate` starts from the committed configuration with no generated outputs
- **THEN** generation runs before resources or tests and the selected client uses the newly generated contract; the SDK path with generation enabled behaves identically

#### Scenario: Check before starting

- **WHEN** ordinary `tinfra test` or `testProjects` finds a missing or stale required artifact
- **THEN** it identifies the binding, path and regeneration action, starts no test or infrastructure and leaves the configuration and artifacts unchanged

#### Scenario: Generation fails partway through

- **WHEN** a writer fails after an earlier binding was generated
- **THEN** the project reports completed and failed destinations, starts no test resources and does not load an older contract as a substitute

### Requirement: Keep managed coordination local and scoped

The proposed runner integration SHALL restrict the run endpoint to loopback, authenticate each request with a fresh run-local credential, validate input before touching the graph and return only authorized outputs needed by the worker. Credentials SHALL NOT appear in application child environments, other runs, diagnostics or artifacts. A worker request owns its wait, not the shared acquisition.

#### Scenario: Invalid request or expired credential

- **WHEN** a request is malformed, missing credentials, from another run or uses an expired credential
- **THEN** it receives no resource output, starts no acquisition and does not expose a credential in the rejection

#### Scenario: A worker disconnects during startup

- **WHEN** two workers wait for the same database and one disconnects
- **THEN** the remaining worker receives the single ready instance; the departing worker does not cancel it and run shutdown still releases it

#### Scenario: A local value is not a host output

- **WHEN** two tests on separate workers select SQL and a service dependent on a test-isolated database
- **THEN** one template is prepared, each worker uses its own test copy for both SQL and the dependent service, and neither the pool nor a mutable proxy controller crosses the host boundary
