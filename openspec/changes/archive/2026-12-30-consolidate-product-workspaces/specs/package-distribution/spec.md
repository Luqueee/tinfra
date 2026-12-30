# Specification Delta

## ADDED Requirements

### Requirement: Distribute four product workspaces

The proposed product workspaces SHALL be exactly `tinfra`, `@tinfra/contracts`, `@tinfra/cli` and `@tinfra/kit`, excluding private tools and fixtures. Retained capabilities SHALL use reviewed public entries. Removed package names SHALL NOT remain aliases or appear in installed imports, declarations, generated files or pins. The two platform-native Go helpers SHALL remain generated release artifacts, not workspaces.

#### Scenario: Install a clean release candidate

- **WHEN** Tinfra packages are packed from a clean checkout after the consolidation
- **THEN** the release contains four workspace tarballs and the existing Linux x64 and Darwin arm64 analyzer tarballs, and all generated imports and public declarations resolve using the installed packages

#### Scenario: Resolve a native Go helper only when needed

- **WHEN** a caller installs bare `tinfra`, the matching CLI, or Tinfra and an explicitly installed matching Go helper
- **THEN** bare Tinfra does not install a helper; the CLI provides the supported platform helper as an optional dependency; and Go discovery works with the matching helper or the existing explicit executable fallback

## MODIFIED Requirements

### Requirement: The `tinfra` package is only the library

The `tinfra` library SHALL own project primitives, resource and client adapters, and reusable programmatic project operations. Its root entry SHALL NOT load or expose CLI, Kit, parser, code generation, runner or optional driver implementation dependencies. Supported optional capabilities SHALL load only when selected, and heavy feature dependencies SHALL NOT be mandatory dependencies of a bare `tinfra` install. Its root public declarations SHALL resolve without those feature dependencies.

#### Scenario: A project that only uses the library

- **WHEN** an external project installs bare `tinfra` without optional tooling and drivers
- **THEN** importing `tinfra` and running a basic HTTP test with `tinfra/node-test` works without installing the CLI, Kit, Vite, TypeScript, Vitest, browser engines or database SDKs

#### Scenario: Declarations stay self-contained

- **WHEN** an external consumer type-checks Tinfra's root declarations without discovery or feature dependencies installed
- **THEN** its Tinfra imports compile without referring to parser packages or removed Tinfra packages

#### Scenario: Select a feature whose dependency is absent

- **WHEN** a programmatic caller selects a feature with an uninstalled optional dependency
- **THEN** the feature reports the missing dependency through its normal error contract, and unrelated capabilities keep working

### Requirement: The command is its own package

The `tinfra` executable SHALL use npm, pnpm or Bun, whichever invoked it, to resolve the exact matching CLI on demand without adding it to the library's install or import graph. The proposed CLI SHALL invoke Tinfra's reusable operations and translate terminal input and output. It MAY provision tooling for its commands. Vitest SHALL remain an optional peer loaded only when selected.

#### Scenario: Running the command

- **WHEN** a user runs a Tinfra command through `npx tinfra@alpha`, `pnpm dlx tinfra@alpha`, or `bunx tinfra@alpha`
- **THEN** the same package manager resolves the matching CLI, passes the arguments and propagates its exit status without requiring the user to name or install `@tinfra/cli`

#### Scenario: Running with the matching CLI cached

- **WHEN** the matching CLI and its dependencies are cached and npm runs offline
- **THEN** the launcher runs the command without consulting the registry

#### Scenario: A project without Vitest

- **WHEN** `tinfra test --runner=node:test` runs in a project where Vitest is not installed
- **THEN** it runs the tests without loading Vitest

### Requirement: Source shapes live in the foundation package

The proposed built-in source option shapes (including `express`, `fastify`, `fiber` and `gin`) SHALL have one non-executing owner in `@tinfra/contracts`; their runtime adapters remain outside that package. `TinfraSources` SHALL map each kind to its options. The library SHALL accept `bind(..., { source })` for any kind in that map, and projects SHALL still be able to extend it by module augmentation.

#### Scenario: A source of a built-in kind

- **WHEN** a config binds `{ source: { kind: 'express', ... } }` with only `tinfra` installed
- **THEN** the options are type-checked against the Express options with no installed parser required

#### Scenario: A source of a custom kind

- **WHEN** a project augments `TinfraSources` with a custom kind and binds a source of that kind
- **THEN** the options are type-checked against the augmentation

#### Scenario: A source of an unknown kind

- **WHEN** a project configures a source whose kind is not in `TinfraSources`
- **THEN** the type check fails
