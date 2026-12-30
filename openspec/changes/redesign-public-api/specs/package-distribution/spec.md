# Proposed 1.0 delta: public entries ([D01, P01–P02](../../plan.md), ADRs 0004, 0005, 0024)

## MODIFIED Requirements

### Requirement: The `tinfra` package is only the library

`tinfra` SHALL own composition, resource and protocol adapters, checks, contract tooling and project operations, without depending on CLI or Kit. Neither importing the root nor using a manual HTTP client SHALL load a runner, parser, compiler, generator, browser, container or database SDK. Declarations SHALL resolve without unpublished workspaces or unrelated optional dependencies. This governs loading, not installation.

#### Scenario: A project that only uses the library

- **WHEN** a clean consumer installs packed `tinfra`, imports the root and makes a manual HTTP request through the protocol entry
- **THEN** it succeeds without installing the CLI, Kit or a runner, evaluating unrelated implementations, downloading components, opening unrelated connections or modifying process-wide configuration
- **AND** a public project operation called from `tinfra/project` returns structured results without terminal prompts or output

#### Scenario: Declarations stay self-contained

- **WHEN** the consumer type-checks its imports without the optional gRPC transport, Vitest or any retired discovery package
- **THEN** root composition and HTTP types resolve and retain their inference without declarations for those packages

#### Scenario: A selected optional implementation is missing

- **WHEN** an operation first needs a missing optional dependency
- **THEN** that operation identifies the missing dependency and how to supply it, and unrelated capabilities remain usable

### Requirement: Source shapes live in the foundation package

The proposed library SHALL keep a single non-executing owner of the source option shapes within the distributed library. `TinfraSources` SHALL map each built-in kind to its own options, `bind` SHALL check that map, and third parties SHALL be able to extend it by declaration merging without installing an obsolete foundation or parser package. The interface SHALL be augmented through `tinfra/codegen`.

#### Scenario: A source of a built-in kind

- **WHEN** a project declares an Express, Fastify, Gin, Fiber, OpenAPI or descriptor source
- **THEN** its options are checked for that kind without evaluating the corresponding importer

#### Scenario: A source of a custom kind

- **WHEN** a consumer augments `TinfraSources` through `declare module 'tinfra/codegen'` with a custom kind and provides its adapter
- **THEN** binding and generation agree on the option type through the same map

#### Scenario: A source of an unknown kind

- **WHEN** a source kind is neither built in nor added to the map
- **THEN** the declaration fails type checking

### Requirement: Technologies ship as components, not npm packages

Tinfra SHALL publish only the npm packages `tinfra`, `@tinfra/cli`, `@tinfra/kit` and `@tinfra/workspaces`. It MUST NOT add a per-technology or per-component npm package. Authors SHALL define components with `tinfra/adapters`. `tinfra/project` and `@tinfra/kit` SHALL operate them with one behavior and one `components.lock` format, and the CLI SHALL expose it as `tinfra component <verb>` and `tinfra cache <verb>`.

#### Scenario: A new first-party component

- **WHEN** Tinfra adds a component for another technology
- **THEN** no new npm package is published

#### Scenario: SDK and Kit interoperate

- **WHEN** a lock written through one SDK is built or verified through the other or through the CLI
- **THEN** the result is the same

### Requirement: Contracts ship within the Tinfra library

The `tinfra` package SHALL contain the contract implementation and expose the contract API from `tinfra/protocols` and `tinfra/codegen`. The release SHALL NOT require or publish a separate package for contracts.

#### Scenario: Installing the library alone

- **WHEN** a consumer installs the packed `tinfra` library and no other Tinfra package
- **THEN** contract runtime imports and TypeScript declarations resolve from `tinfra`

#### Scenario: Using contract capabilities

- **WHEN** a consumer builds an HTTP, RPC or web contract from the `tinfra` domain entries and passes it to the relevant Tinfra capability
- **THEN** the contract is accepted

## ADDED Requirements

### Requirement: Import by responsibility

The root values SHALL be `tinfra`, `ref`, `template`, `TinfraError`, `ResourceError`, `CycleError` and `open`. Each specialist symbol SHALL have one owner among `resources`, `engines`, `protocols`, `checks`, `codegen`, `adapters` and `project` under `tinfra/`, with no vendor entry. `tinfra/vitest`, `tinfra/node-test` and `tinfra/bun-test` SHALL load only their own runner.

#### Scenario: Check the approved entries

- **WHEN** a packed consumer of the release imports from the root, the seven domain entries and the three runner entries
- **THEN** each value of the [public inventory](../../public-inventory.md) resolves from its entry in ESM and declarations, each importable type resolves in declarations, each grouped function is a member of its group and not an export, and no withdrawn or private name resolves

#### Scenario: Check the entries of an unfinished phase

- **WHEN** a phase before the last one is reviewed on the shared branch
- **THEN** the same check covers the names that the finished phases deliver, a name whose replacement comes later keeps its current export and is listed as pending, and the release has nothing pending

#### Scenario: Open a resource without a project

- **WHEN** a caller uses `await using db = await open(postgres(), { plugins: [docker()] })` or opens a `network` declaration
- **THEN** the same generic `open` acquires either and disposal releases it; a declaration with unresolved references is rejected before acquisition, and there is no `network.open()`

#### Scenario: Choose a domain

- **WHEN** a caller declares a resource, selects an engine, uses a protocol, checks a property, generates a contract, implements an adapter or automates a project
- **THEN** the corresponding named entry owns that operation, without making the consumer import any other domain for the same symbol

#### Scenario: Extend a catalog without changing composition

- **WHEN** a new database implements an existing resource and driver port
- **THEN** users find its declaration with the other resources, implementers use the existing adapter contract, and neither the root surface nor `bind` overloads change

#### Scenario: Consumers import a mixed environment

- **WHEN** a project uses `tinfra` and `ref`, `postgres` and `service`, `docker`, `http`, `check` and `vitest`
- **THEN** each resolves from its approved owner in the installed ESM and declaration graphs without duplicating specialist exports at the 1.0 root

#### Scenario: Reuse the SDK behind the CLI

- **WHEN** a script calls `testProjects` through its project SDK entry or the supported Kit re-export
- **THEN** both reach the same operation as the CLI without parsing terminal text, printing, prompting implicitly or starting a CLI subprocess; the launcher still resolves its matching CLI separately

#### Scenario: A generator or scaffold emits an import

- **WHEN** Tinfra generates code, a declaration augmentation, an example, a demo or an edited project configuration
- **THEN** it uses the reviewed public owners, not private files, retired packages or the old catch-all root, and the result resolves outside the monorepo

### Requirement: Export only the types a caller must name

A type SHALL be public only when a caller needs to write its name: to implement a port, declare reusable options or keep a result outside its call. A type that a signature lets TypeScript infer SHALL NOT be exported separately. Each withdrawal SHALL name its replacement and migration.

#### Scenario: Use a function without naming its types

- **WHEN** a caller passes literal options and reads the result in the same file
- **THEN** both are fully typed and completed without a type import

#### Scenario: Extend Tinfra from outside

- **WHEN** a third party implements a resource, driver or runner port in another package
- **THEN** every type it must write is exported by that port's domain entry

#### Scenario: Emit declarations from an inferred value

- **WHEN** a consumer exports a value inferred from Tinfra and compiles with `declaration: true` under Bundler or NodeNext
- **THEN** its declarations compile without an inaccessible-name error; a type that fails this check stays public

### Requirement: Keep Effect out of public declarations

No declaration of a public entry SHALL refer to `effect`, directly or through any type it uses, inferred ones included. A public type that comes from an internal Effect schema SHALL be written as plain TypeScript and checked against that schema. The architecture gate SHALL follow the types across files, not read only the exported signature. Effect inside Tinfra is not affected.

#### Scenario: A web contract

- **WHEN** a consumer imports `WebContract`, calls `contracts.decodeWebContract` or reads the report of `discoverWeb`
- **THEN** the declarations it reaches do not import `effect`, and the type accepts and rejects the same values as the schema

#### Scenario: A new leak

- **WHEN** a public type starts to use a private type that is inferred from an Effect schema
- **THEN** `bun run check:api` or the architecture check fails and names the export and the path to `effect`

### Requirement: Group advanced functions by capability

Functions for adapter authors, code generation and tooling that share a capability SHALL be members of one named value of their entry, such as `conformance`, `drivers`, `artifacts` or `manifest`. Reading a group SHALL load no implementation, and calling a member SHALL load only what that member needs. A new technology SHALL add a member, not an export of the entry.

#### Scenario: Prove a third-party engine

- **WHEN** an author imports `conformance` from `tinfra/adapters` and calls `conformance.container(engine)`
- **THEN** the container suite runs, and no browser, database driver or unrelated suite is evaluated

#### Scenario: Add a capability to a group

- **WHEN** Tinfra adds a conformance suite or a source importer
- **THEN** it appears as a member of its group, and the values exported by the entry do not change

### Requirement: Keep built-ins installed and generated code self-sufficient

Built-in implementations SHALL stay installed with `tinfra` and be evaluated only on use. A generated runtime SHALL resolve every import through the consumer's direct dependencies or a public owner that declares it, never through hoisting of a transitive dependency such as `ajv`.

#### Scenario: Load a generated client with strict dependencies

- **WHEN** a clean pnpm consumer that depends only on `tinfra`, with hoisting disabled and no parent `node_modules`, loads a generated client
- **THEN** its runtime resolves and validates

### Requirement: Defer implementation loading until use

Importing a proposed catalog and synchronously declaring entries SHALL NOT evaluate heavyweight implementations, fetch artifacts or acquire resources. A consumer SHALL NOT need bundler tree shaking to obtain this behavior.

#### Scenario: Select only PostgreSQL

- **WHEN** a fresh process imports `postgres` from the resource catalog, declares it and later connects through its relational client
- **THEN** declaration loads no database SDK, `pg` is first needed at a connection, and unrelated MySQL, MongoDB, Redis, Testcontainers and browser implementations remain unevaluated

#### Scenario: Import an engine without selecting it

- **WHEN** a consumer imports the engines catalog without launching a browser or starting a container
- **THEN** no browser is provisioned, daemon contacted, plugin globally registered or unrelated SDK loaded, including through shared emitted chunks

## REMOVED Requirements

### Requirement: One library entry for non-runner capabilities

**Reason:** The root no longer exposes every capability. `Import by responsibility` defines the entries.

**Migration:** Import each name from the root, its domain entry or its runner entry, as the [public inventory](../../public-inventory.md) lists. Regenerate generated code.
