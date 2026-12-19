# package-distribution Specification

## Purpose

Describe how Tinfra is distributed so that each package has one responsibility and a user installs only what they use.

## Requirements

### Requirement: The `tinfra` package is only the library

The `tinfra` package SHALL contain what a project's `tinfra.config.ts` and tests import to describe and use an environment (the `tinfra` object, bindings, scopes, values, isolation, typed clients) and SHALL NOT depend on `vite`, `vitest` as a dependency, a source parser package (`@tinfra/discovery-ts`, `@tinfra/discovery-go`), the code generator, the Compose importer or a logger. Its published declarations SHALL NOT reference those packages.

#### Scenario: A project that only uses the library

- **WHEN** a project installs `tinfra` and nothing else from Tinfra
- **THEN** `import { tinfra } from 'tinfra'` works, and its installed dependencies are the runtime, contracts, discovery (types only), HTTP client and Effect packages, with no parser, code generator, `vite` or logger

#### Scenario: Declarations stay self-contained

- **WHEN** the declaration files of `tinfra` are type-checked in a project without any discovery package installed
- **THEN** they compile

### Requirement: The command is its own package

The `tinfra` package SHALL provide the public `tinfra` executable. The launcher SHALL use the initiating package manager (npm, pnpm or Bun) to resolve the exact matching version of the separately packaged CLI implementation on demand, without adding it to the library's install or import graph. The existing commands and their runners SHALL remain implemented in `@tinfra/cli`; Vitest SHALL remain an optional peer loaded only when selected.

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

The options of each built-in source kind (`express`, `fastify`, `fiber`, `gin`) SHALL be defined in `@tinfra/discovery`, which has no dependencies, and re-exported by the parser packages. `TinfraSources` SHALL map each kind to its options, and the library SHALL accept `bind(..., { source })` for any kind in it. A project SHALL extend `TinfraSources` by module augmentation to add a custom kind.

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
