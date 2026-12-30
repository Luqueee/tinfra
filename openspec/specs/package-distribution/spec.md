# package-distribution Specification

## Purpose

Describe how Tinfra is distributed: which npm packages exist, what each one is responsible for, and what installing and importing them does.

## Requirements

### Requirement: The `tinfra` package is only the library

The `tinfra` library SHALL own project primitives, resource and client adapters and the programmatic project operations. It SHALL NOT depend on `@tinfra/cli` or `@tinfra/kit`. Importing its root SHALL NOT load CLI, Kit, parsers, generators, runners or concrete providers. Its root public declarations SHALL resolve without optional runners or third-party adapters installed.

#### Scenario: A project that only uses the library

- **WHEN** a project installs `tinfra` without the CLI or Kit and imports its root
- **THEN** environment declarations, contracts and built-in adapters are available without loading optional runners, parsers, generators or provider SDKs
- **AND** a public project operation called from `tinfra` returns structured results without terminal prompts or output

#### Scenario: Declarations stay self-contained

- **WHEN** a consumer type-checks the installed `tinfra` root without optional runners or third-party adapters
- **THEN** its root declarations resolve

### Requirement: The command is its own package

The `tinfra` executable SHALL use npm, pnpm or Bun, whichever invoked it, to resolve the exact matching CLI on demand without adding it to the library's install or import graph. `@tinfra/cli` SHALL implement the commands by calling Tinfra's reusable operations and translating terminal input and output. Vitest SHALL remain an optional peer loaded only when selected.

#### Scenario: Running the command

- **WHEN** a user runs a Tinfra command through `npx tinfra@alpha`, `pnpm dlx tinfra@alpha`, or `bunx tinfra@alpha`
- **THEN** the same package manager resolves the matching CLI, passes the arguments and propagates its exit status without requiring the user to name or install `@tinfra/cli`

#### Scenario: Running with the matching CLI cached

- **WHEN** the matching CLI and its dependencies are cached and npm runs offline
- **THEN** the launcher runs the command without consulting the registry

#### Scenario: A project without Vitest

- **WHEN** `tinfra test --runner=node:test` runs in a project where Vitest is not installed
- **THEN** it runs the tests without loading Vitest

### Requirement: Runner integrations are subpaths of the library

`tinfra/vitest` and `tinfra/node-test` SHALL remain subpaths of `tinfra`, each loading its runner only when imported, with `vitest` declared as an optional peer dependency of `tinfra`. A project that does not use a runner SHALL NOT need it installed.

#### Scenario: Declaring tests with Vitest

- **WHEN** a test file imports `vitest` from `tinfra/vitest` and calls `t.test(vitest)`
- **THEN** it works as before

#### Scenario: A project without Vitest

- **WHEN** a project that does not install `vitest` imports `tinfra`
- **THEN** it imports without error and without resolving `vitest`

### Requirement: Source shapes live in the foundation package

The options of each built-in source kind (such as `express`, `fastify`, `fiber` and `gin`) SHALL be defined once, in `tinfra`, apart from the code that reads the sources. `TinfraSources` SHALL map each kind to its options, and the library SHALL accept `bind(..., { source })` for any kind in it. A project SHALL be able to add a custom kind by augmenting `TinfraSources` in module `tinfra`.

#### Scenario: A source of a built-in kind

- **WHEN** a config binds `{ source: { kind: 'express', ... } }` with only `tinfra` installed
- **THEN** the options are type-checked against the Express options

#### Scenario: A source of a custom kind

- **WHEN** a project augments `TinfraSources` with a `custom` kind and binds a source of that kind
- **THEN** the options are type-checked against the augmentation

#### Scenario: A source of an unknown kind

- **WHEN** a config binds a `source` whose kind is not in `TinfraSources`
- **THEN** the type check fails

### Requirement: Create and run a demo project

`tinfra create demo` SHALL create a `tinfra-demo` directory in the current directory and leave a runnable example project there. It SHALL use the initiating package manager to install the matching `tinfra` package, declare a local HTTP service and run its Node test. Existing paths MUST NOT be overwritten.

#### Scenario: First demo

- **WHEN** a user runs `tinfra create demo` through one of the three supported executors from an empty directory on Node
- **THEN** Tinfra creates the project and runs a passing HTTP test without requiring Docker or a separate CLI install, and pnpm and Bun do not require npm

#### Scenario: Existing demo path

- **WHEN** `tinfra-demo` already exists as a file, directory or symbolic link
- **THEN** the command fails without changing that path

### Requirement: Install the built-in adapter dependencies with Tinfra

Installing `tinfra` SHALL install the JavaScript SDKs and tooling needed for built-in adapters, configuration loading and standalone generation without a separate install command. Installation SHALL NOT download browsers or modify the operating system. Third-party adapters, Vitest and the other optional peers SHALL be installed by the project that uses them.

#### Scenario: Install Tinfra in a clean project

- **WHEN** a project installs packed `tinfra` with npm, pnpm or Bun without SDKs in its manifest
- **THEN** Playwright, Puppeteer, database and container SDKs and project tooling resolve from Tinfra without installing the CLI, Kit or Vitest and without downloading browsers

### Requirement: Distribute four product workspaces

The product workspaces SHALL be exactly `tinfra`, `@tinfra/cli`, `@tinfra/kit` and `@tinfra/workspaces`, excluding private tools and fixtures. Capabilities SHALL use reviewed public entries. Retired package names SHALL NOT remain as aliases or appear in installed imports, declarations, generated files or pins.

#### Scenario: Install a clean release candidate

- **WHEN** Tinfra packages are packed from a clean checkout
- **THEN** the release contains those four tarballs, and all generated imports and public declarations resolve using the installed packages

### Requirement: One library entry for non-runner capabilities

`tinfra` SHALL expose all library capabilities from its root, including `http.client` and `grpc.client`. Only the runner integrations `tinfra/vitest`, `tinfra/node-test` and `tinfra/bun-test` SHALL be package subpaths. Importing the root SHALL NOT require a runner or the optional gRPC transport. The CLI, Kit and workspace adapters SHALL remain separate packages.

#### Scenario: Consumers import a mixed environment

- **WHEN** a project imports `tinfra`, `service`, `http`, `grpc`, `docker`, `postgres` and `playwright` from `tinfra`
- **THEN** the imports resolve together without loading optional runners or opening resources

#### Scenario: A generated client uses the public entry

- **WHEN** Tinfra emits a client or a web model registry
- **THEN** its Tinfra imports and module augmentations target `tinfra`, not a removed capability subpath

### Requirement: Contracts ship within the Tinfra library

The `tinfra` package SHALL contain the contract implementation and expose the contract API from its root. The release SHALL NOT require or publish a separate package for contracts.

#### Scenario: Installing the library alone

- **WHEN** a consumer installs the packed `tinfra` library and no other Tinfra package
- **THEN** contract runtime imports and TypeScript declarations resolve from `tinfra`

#### Scenario: Using contract capabilities

- **WHEN** a consumer builds an HTTP, RPC or web contract from `tinfra` and passes it to the relevant Tinfra capability
- **THEN** the contract is accepted

### Requirement: A checkout runs its own CLI

When the `tinfra` package runs from a checkout of the Tinfra repository and the CLI beside it is built, the launcher SHALL run that CLI instead of resolving the published one, so unreleased changes of the library and the CLI run together. An installed package SHALL keep resolving the published CLI.

#### Scenario: Linked from a checkout

- **WHEN** a project links `tinfra` from a checkout whose `packages/cli` is built
- **THEN** the `tinfra` command runs that CLI with the same Node and environment, without consulting the registry

#### Scenario: Installed from the registry

- **WHEN** `tinfra` is installed in `node_modules` and a different package named `cli` sits beside it
- **THEN** the launcher ignores it and resolves the matching published `@tinfra/cli` as before

### Requirement: Bun runner subpath

`tinfra/bun-test` SHALL be a subpath of `tinfra` that loads `bun:test` only when imported. It SHALL add no dependency or peer dependency, and the `tinfra` entry point and the other subpaths SHALL keep loading on Node without Bun.

#### Scenario: A Node project that does not use Bun

- **WHEN** a project on Node imports `tinfra`, `tinfra/vitest` or `tinfra/node-test`
- **THEN** it loads without Bun installed

#### Scenario: A project that runs its tests with Bun

- **WHEN** a test file imports `bunTest` from `tinfra/bun-test` and runs under `bun test`
- **THEN** the import resolves to Bun's built-in `bun:test`

### Requirement: Technologies ship as components, not npm packages

Tinfra SHALL publish only the npm packages `tinfra`, `@tinfra/cli`, `@tinfra/kit` and `@tinfra/workspaces`. It MUST NOT add a per-technology or per-component npm package. Component support SHALL be available to authors from both `tinfra` and `@tinfra/kit`, with one behavior and one `components.lock` format, and the CLI SHALL expose it as `tinfra component <verb>` and `tinfra cache <verb>`.

#### Scenario: A new first-party component

- **WHEN** Tinfra adds a component for another technology
- **THEN** no new npm package is published

#### Scenario: SDK and Kit interoperate

- **WHEN** a lock written through one SDK is built or verified through the other or through the CLI
- **THEN** the result is the same

### Requirement: Installing and importing packages fetches no component

Installing or importing any Tinfra package MUST NOT download, extract, build or cache a component, and MUST NOT run an install script to do so.

#### Scenario: Offline import

- **WHEN** a packed Tinfra package is installed and imported without network access and with an empty component cache
- **THEN** the import succeeds and no component file is created

### Requirement: The Go analyzer stays bundled

The Go discovery analyzer SHALL ship inside the `tinfra` package. Gin and Fiber discovery MUST NOT depend on a component download.

#### Scenario: Go discovery offline

- **WHEN** an installed `tinfra` discovers a Gin or Fiber source offline with an empty component cache
- **THEN** discovery uses the bundled analyzer as before
