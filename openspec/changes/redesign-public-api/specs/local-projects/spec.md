# Proposed 1.0 delta: managed execution ([D03–D04, D23, P05](../../plan.md), ADRs 0012, 0024)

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

### Requirement: Generate and check project clients

`tinfra generate` SHALL prepare every configured source-backed binding by default, or the one named on the command, without starting services. `tinfra generate --check` SHALL regenerate the same selection in memory and report missing or changed files without writing project outputs or caches or evaluating generated code. SDK equivalents SHALL behave identically.

#### Scenario: Gate committed outputs in CI

- **WHEN** a project commits its generated outputs
- **THEN** CI runs `--check` before any regeneration, then type checking and tests
- **AND** checking just-written files is not drift evidence against a reviewed revision

#### Scenario: Leave outputs untracked

- **WHEN** a project intentionally does not commit generated outputs
- **THEN** it generates before type checking and tests, and `--check` does not generate to compensate

#### Scenario: Check a project in CI

- **WHEN** a project's generated client file is missing or stale
- **THEN** check mode fails and lists the affected files, saying which are missing or changed, without rewriting them

#### Scenario: Generate a source-backed binding

- **WHEN** a `tinfra` object binding declares a source
- **THEN** generation writes its contract module, declarations, the project module and any configured OpenAPI output, and check mode reports any of them if missing or stale without writing; discovery caches are separate from generated artifacts

#### Scenario: Protect an OpenAPI output

- **WHEN** a configured OpenAPI output is outside the project, is a symbolic link, or an existing file lacks the generated-by-Tinfra header
- **THEN** generation refuses it rather than overwriting a handwritten or external file; output directories that resolve through symbolic links are rejected on write

#### Scenario: Cache source discovery

- **WHEN** an adapter provides a fingerprint that covers every input able to change its result, and none has changed
- **THEN** generation may reuse its discovery cache; an adapter that cannot establish this returns `undefined` and is analyzed again

### Requirement: Execute a project

`tinfra test` SHALL host one incremental infrastructure session per managed run, serve authorized requests on demand and release shared resources at run end. Launcher and SDK (`tinfra/project`, no `@tinfra/cli`) SHALL use one engine. Workers instantiate local values, clients and shorter scopes from re-imported configuration. Only authorized serializable outputs, endpoint descriptions and coordination data cross the boundary; never proxy controllers or live transports.

#### Scenario: Use a generated client in a project test

- **WHEN** a source-backed binding uses its generated contract and the test requests the binding
- **THEN** the worker supplies a typed client using the same validation and operation surface as the manual client, without receiving a live client from the host

#### Scenario: Invoke project commands programmatically

- **WHEN** a caller uses `generateProjects`, `checkProjects` or `testProjects` from `tinfra/project`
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

#### Scenario: Announce the run

- **WHEN** the host of `tinfra test` accepts requests and no resource has started
- **THEN** the CLI prints `Ready: resources start when a test asks for them`, and it lists no binding as ready

#### Scenario: Cancel programmatic execution

- **WHEN** a programmatic command is aborted
- **THEN** discovery and execution observe cancellation, later bindings are not started, shared acquisitions are interrupted on run cancellation and cleanup retains its own deadline

### Requirement: Select the resources a test run acquires

Acquisition SHALL be driven by the tests that actually run. Inferred first-parameter keys, explicit `needs` and dynamic `get` SHALL converge on the same authorization, graph and scoped acquisition mechanism. No Tinfra file pre-analysis, callback rewriting, temporary loader or runner transform SHALL be required for fixture selection. An explicit `--only` or SDK `only` restriction SHALL NOT be bypassed by any of these paths. Unknown names SHALL be rejected before acquiring the invalid selection.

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

#### Scenario: Disable inference

- **WHEN** a project that relied on `testing({ inferNeeds: false })` runs `tinfra test` without `--only`
- **THEN** that setting no longer exists: the run acquires what its running tests request, and starting more takes an explicit preload request

#### Scenario: Infer the resources of selected files

- **WHEN** a selected file registers a callback imported from a helper and the original signature destructures `{ api, sql: db }`
- **THEN** runtime selection requests `api` and `sql` and their prerequisites without reading the helper's source file to plan acquisition

#### Scenario: Same-file registrations

- **WHEN** a selected file declares a managed test directly using its imported runner adapter
- **THEN** its selection is read when the test runs, from the inline callback or literal `needs`, without pre-executing the file to plan; importing a prebuilt test function is not a request to host all resources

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

### Requirement: Share project operations across terminal and programmatic callers

`tinfra/project` SHALL export Promise-based project operations (inspect, plan and write a setup, add, generate, check, web discovery, introspect, compose, doctor, clean, components and test) that the CLI also uses. Callers SHALL receive structured results, failures and events without installing the CLI, parsing terminal text or changing the process exit status. Trust, consent, cancellation and ownership rules SHALL apply to both.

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

### Requirement: Run a project's tests with Bun

`tinfra test` SHALL accept `--runner=bun:test`, as SHALL the `runner` option of `testProjects`. It SHALL host the run's shared resources, start `bun test --isolate` so each file has its own module registry, connect those files to the host, fail when `bun test` fails and close the host afterwards. Files and name filters SHALL be passed to `bun test`.

#### Scenario: Run the tests with Bun

- **WHEN** the caller runs `tinfra test --runner=bun:test` in a project whose tests use `bunTest`
- **THEN** each shared resource that the tests need starts once, every file takes it from the host, and the command succeeds when `bun test` does and fails otherwise, naming its exit code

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

`node --test` and `bun test` SHALL be launched by one shared implementation; each runner only declares its command, arguments, default file patterns and which executable must be on the `PATH`.

#### Scenario: Both process runners receive the outputs

- **WHEN** `tinfra test` runs with `--runner=node:test` or `--runner=bun:test`
- **THEN** the same launcher starts the runner's command over the selected files, connected to the run's host

### Requirement: Include directly registered tests in resource inference

Tinfra SHALL apply the inference rules to direct `t.test(runner)(...)` registrations, including explicit `needs` and supported inline destructuring.

#### Scenario: A direct registration needs a binding

- **WHEN** a selected direct registration declares or infers a binding
- **THEN** Tinfra hosts the binding and passes it to the test as for a registration through a local variable

### Requirement: Fail early when a declared executable is missing

Before any resource of an acquisition starts, the `requires` of every service that it is going to start SHALL be checked. When any executable is missing, the acquisition SHALL fail without acquiring or spawning anything, with a `TinfraError` with code `missing_binary` that lists every missing executable with its service and `hint`. Resources of earlier acquisitions MAY already be running.

#### Scenario: Every executable is found

- **WHEN** an acquisition starts a service whose `requires` are all on its `PATH`
- **THEN** it starts normally

#### Scenario: Executables are missing

- **WHEN** a request needs bindings that declare several missing executables
- **THEN** that request acquires no resource and spawns no process, and the failure names each service and executable with its `hint`

#### Scenario: Another test already started its resources

- **WHEN** one test is using its database and another requests a service whose executable is missing
- **THEN** only the second request fails, and the database is released as usual

### Requirement: Pass a run only on a confirmed outcome

A managed run of any runner SHALL succeed only after workers report results, then confirmed closure for the same run and version, without failures, and exit with code 0. A thrown value SHALL be a failure even when falsy. A missing, duplicate or incompatible report, lost channel or unconfirmed closure SHALL fail the run, and no later report SHALL clear a failure.

#### Scenario: An empty value is thrown

- **WHEN** runner startup, a reporter, execution or a shutdown step throws or rejects with `undefined`, `null`, `false`, `0`, `NaN` or an empty string
- **THEN** the run fails and says what was thrown

#### Scenario: Vitest exits before reporting

- **WHEN** project code ends the process of Vitest, or of a worker of another runner, with code 0 before results and closure are confirmed
- **THEN** the run fails saying that the runner exited before reporting its result, even if that code sent a message that imitates a passed result
- **AND** results already reported are kept when only closure fails

#### Scenario: A very large error

- **WHEN** the runner itself, not a test, fails to run or to shut down with an error message of about 1 MiB
- **THEN** the run fails with the message cut to at most 64 KiB, whatever its characters; the output that the runner prints is not cut

#### Scenario: The run and the shutdown fail

- **WHEN** a test fails and shutdown also throws, times out or loses its terminal message
- **THEN** the error of the command holds the failed test run first and then the shutdown failure or unconfirmed cleanup, with the exit code defined in the `cli-output` delta

#### Scenario: A terminal message is not sufficient

- **WHEN** a child reports apparent success but exits abnormally or a later failure contradicts the message
- **THEN** the run fails; a shutdown deadline cannot authorize a green result

## RENAMED Requirements

- FROM: `### Requirement: Pass only a confirmed Vitest run`
- TO: `### Requirement: Pass a run only on a confirmed outcome`

## ADDED Requirements

### Requirement: Resolve generated clients after source planning

Project commands SHALL load the same source declarations before and after generation. `test --generate` SHALL complete generation before collection and acquisition; other managed tests SHALL only check freshness. With `--only` or SDK `only`, both SHALL cover the sources of the named bindings and of those they need, plus every web binding, and no other contract. A missing or stale one SHALL fail with an actionable diagnostic before any service is acquired.

#### Scenario: Restrict the run to one binding

- **WHEN** `--only=api` runs where `api` needs `auth`, both and `billing` have sources and a web binding exists that `--only` does not name
- **THEN** `api`, `auth` and the web binding are generated with `--generate`, or checked without it, and `billing` is neither

#### Scenario: Start with no client artifacts

- **WHEN** `tinfra test --generate` starts from the committed configuration with no generated outputs
- **THEN** generation runs before test collection, resources or loading generated clients, tests can import the public modules and the selected client uses the newly generated contract; the SDK path with generation enabled behaves identically
- **AND** no configuration rewrite, untyped placeholder or evaluation of an obsolete client is needed to discover the source

#### Scenario: Check before starting

- **WHEN** ordinary `tinfra test` or `testProjects` finds a missing or stale required artifact
- **THEN** it identifies the binding, path and regeneration action, starts no test or infrastructure and leaves the configuration and artifacts unchanged

#### Scenario: Upgrade with code generated by an earlier version

- **WHEN** a required artifact was written by a Tinfra version whose format is no longer supported
- **THEN** ordinary tests stop before acquisition and name `tinfra generate`, without importing the old module or rewriting it

#### Scenario: Generation fails partway through

- **WHEN** a writer fails after an earlier binding was generated
- **THEN** the project reports completed and failed destinations, starts no test resources and does not load an older contract as a substitute

#### Scenario: Run only part of the project

- **WHEN** `--only=api` is used, with or without `--generate`, while the source of an unrelated `billing` binding is missing or invalid
- **THEN** `api`, the bindings it needs and the sources those declarations use directly are prepared or checked and run, and `billing`'s source and outputs are neither read, written nor checked
- **AND** the scope acquires nothing ahead of demand, reading a source does not acquire its service, and resource references or startup ordering do not become generator dependencies, which remain explicit

#### Scenario: A test imports a contract outside the selection

- **WHEN** a test run with `--only=api` imports `billing`'s pure contract
- **THEN** `billing`'s service is not acquired for that import, and preparing or verifying the contract requires selecting it or running generation or check for it
- **AND** the command does not analyze test files before collection to infer modules, nor claim to have checked the unselected contract

### Requirement: Offer one project view to tests

The generated `project` SHALL give tests one view of its declared graph: `project.test(runner)` covers every declared binding, such as `api`, `billing` and `db`, without manually merging views of the same project or adding `needs`. Selection and acquisition rules are unchanged, and using the shared view SHALL NOT require checking unrelated bindings' signatures. `include` composes distinct projects only.

#### Scenario: Add generated bindings one at a time

- **WHEN** `db` is declared manually, another binding's output is invalid, and `orders` and `accounts` are generated separately, in either order
- **THEN** the unchanged configuration and `project.test` expose the same resource names, and each generated binding gains its own completions and types without mixing operations or touching another binding's files
- **AND** a binding left out of generation offers no invented methods

#### Scenario: Test a whole project

- **WHEN** a generated project is opened with `const test = project.test(vitest)` and a test destructures `{ api, billing, db }`
- **THEN** each binding has its own inferred type and only the requested bindings and their prerequisites are acquired

#### Scenario: Compose distinct projects

- **WHEN** two distinct projects that each declare `api` are composed with `include` under different names
- **THEN** each `api` keeps the contract and types of its own project

### Requirement: Preload only on explicit request

`--only` and SDK `only` SHALL restrict what a run may acquire without acquiring it. Preload SHALL be a separate, optional, explicit request, limited to permitted shared bindings and finished before the runner starts. `onReady` SHALL mean the host accepts requests, with only preloaded outputs.

#### Scenario: Restrict without preload

- **WHEN** a run uses `--only=api` and requests no preload
- **THEN** `onReady` reports empty outputs and nothing starts until a test asks

#### Scenario: Preload outside the selection

- **WHEN** preload names a binding the selection does not permit
- **THEN** the run fails before starting it

### Requirement: Exchange a minimal versioned connection

A request to the run host SHALL carry only the version, run and request identity and binding names. The reply SHALL give authorized outputs and deferred dependencies, or a rejection with code, node, phase and rollback state. A third-party runner SHALL attach through a capability of the run, never a global registry, and no connection failure SHALL open another host.

#### Scenario: Acquisition is rejected

- **WHEN** a requested node fails to become ready
- **THEN** the worker receives its code, node, phase and whether rollback is confirmed, without credentials or a live object

#### Scenario: Incompatible version

- **WHEN** host and worker disagree on the protocol version
- **THEN** the request is rejected before it touches the graph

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
