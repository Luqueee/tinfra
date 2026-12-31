# Proposed 1.0 delta: Kit consumers ([D01–D02](../../plan.md), ADR 0024)

## MODIFIED Requirements

### Requirement: Every command has a programmatic operation

Every CLI operation SHALL be usable through both `tinfra/project` and `@tinfra/kit`, as the same function, without installing or invoking the CLI or parsing terminal output, with the same typed inputs, results, errors, cancellation and progress. Terminal formatting, argument syntax and process exit codes SHALL belong only to the CLI. `create demo` is two such operations: `createDemo`, then `testProjects`.

#### Scenario: An agent performs a command without a terminal

- **WHEN** a caller uses either package for the equivalent of `doctor`, `clean`, `generate`, `test`, `introspect`, `compose`, `create`, `add`, `discover-web`, `component` or `cache`
- **THEN** the same options, selection, consent requirements, externally observable actions and failure reasons are available programmatically without an interactive prompt or changes to the caller's exit code

#### Scenario: A new tool is proposed

- **WHEN** a command or behavioral flag of the CLI usage has no equivalent SDK and Kit operation
- **THEN** the command parity test fails until both packages offer that behavior

### Requirement: Expose component authoring and maintenance as structured operations

`tinfra/project` and `@tinfra/kit` SHALL expose `components.{build,lock,verify,pack}` and `cache.{list,pull,verify,remove,prune}` as cancellable Promise operations with readonly TypeScript contracts. Results MUST include applicable identities, digests, byte counts, paths, actions and skip reasons. Failures MUST give a stable code, safe message and recovery hint; a cancelled operation rejects with the signal's reason instead. Logs and results MUST NOT disclose credentials.

#### Scenario: Prepare a known component without loading a project

- **WHEN** a script calls `cache.pull` with explicit component declarations and later calls `cache.verify` from the other package
- **THEN** the verified identities agree, the script can distinguish cached from downloaded entries, and neither operation starts the components

#### Scenario: Inspect versus execute

- **WHEN** an agent inspects a project that declares a remote component
- **THEN** inspection does not execute configuration, fetch files or run a build; evaluating trusted project configuration or running a build requires a separate explicit action

#### Scenario: A transfer fails

- **WHEN** an authenticated source rejects a request or the caller cancels it
- **THEN** the program can distinguish the causes without parsing prose, no secret appears in progress or diagnostics and the process remains under caller control

## ADDED Requirements

### Requirement: Operate projects from Kit, author components from the SDK

`@tinfra/kit` SHALL export the project operations with the names and groups of `tinfra/project`, including installing, checking and caching components. It SHALL NOT export the pieces that author a component: definitions, sources, conformance suites and their types belong to `tinfra/adapters`. Every CLI operation SHALL stay available from Kit.

#### Scenario: Author a component

- **WHEN** an author defines a component from local files
- **THEN** `defineComponent` and `componentSources` come from `tinfra/adapters`, and Kit does not export them

#### Scenario: Manage a component

- **WHEN** a script builds, locks, verifies or packs a component, or manages its cache
- **THEN** it does so through Kit or `tinfra/project` with the same result

#### Scenario: A project operation fails

- **WHEN** an operation called through Kit fails for a reason that the caller can fix
- **THEN** it rejects with `ProjectError`, the same class that `tinfra/project` exports, with its `code` and `hint`

### Requirement: Represent listening ports and endpoints explicitly in manifest version 2

Kit and the project SDK SHALL produce version 2 manifests. A process takes `listen`, a generic container declares named `endpoints` with protocols and a database takes its image in `container.image`. Only an argument in the command may request `{port}` substitution. Environment values, including values read from secrets, SHALL remain literal. Validation, rendering, command and image permissions and live probes SHALL agree on the same declarations.

#### Scenario: A caller supplies a saved version 1 manifest

- **WHEN** a caller validates, writes or probes a version 1 manifest, even with permission to execute commands
- **THEN** the operation reports the unsupported version with instructions to move to `listen`, `endpoints` and `container.image`, without writing a configuration, starting a process or pulling an image

#### Scenario: Probe and render the same project

- **WHEN** a version 2 project includes a service with `listen.env`, a named container endpoint, a reference to it and a database with a selected image
- **THEN** probing and the rendered configuration agree on the environment variable, the endpoint reached and the actual image to run, without granting permission for a different image

### Requirement: Render configurations against the canonical public entries

Kit and the project SDK SHALL render the proposed composition API and canonical imports for the declared capabilities. Rendering SHALL preserve deterministic output, explicit approval for edits, escaping, dependency order and existing protections against overwriting unrelated changes. Rendering SHALL NOT run a project, start services or install an SDK to discover import paths.

#### Scenario: Generate a mixed configuration

- **WHEN** an approved manifest uses a database, container engine, process, symbolic reference and HTTP client
- **THEN** the emitted configuration resolves against the installed entries for composition, resources, engines and protocols, without specialist imports from the root or reliance on workspace source paths

#### Scenario: A proposed edit has not been approved

- **WHEN** the configuration edit is declined or no approval is supplied
- **THEN** Kit leaves the existing configuration unchanged, including its imports and binding options

#### Scenario: Invoke the same operation through Kit and the SDK

- **WHEN** the supported project operation is loaded through Kit and the approved project SDK entry
- **THEN** the two exports reference the same implementation and return the same typed result without terminal side effects

#### Scenario: Prepare a web binding from eligible evidence

- **WHEN** an approved web configuration edit has one established target, command and fixed port under the existing Kit policy
- **THEN** the SDK and Kit emit a compatible service endpoint and `web.bind(driver)` with a single selected driver, leaving model selection and output-root resolution to the binding
- **AND** preparing configuration does not provision a browser, add an implicit proxy, run discovery, inject identifiers or assume consent for live observation; unsupported or ambiguous targets are reported, not guessed
