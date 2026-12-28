# Specification Delta

## ADDED Requirements

### Requirement: Technologies ship as components, not npm packages

_Status: proposed. Policy: TINFRA-SPECIFICATION §12.2 and §12.3 (registered package boundaries)._

Tinfra SHALL publish only the npm packages `tinfra`, `@tinfra/cli`, `@tinfra/kit` and `@tinfra/workspaces`. It MUST NOT add a per-technology or per-component npm package. Component support SHALL be available to authors from both `tinfra` and `@tinfra/kit`, with one behavior and one `components.lock` format, and the CLI SHALL expose it as `tinfra component <verb>` and `tinfra cache <verb>`.

#### Scenario: A new first-party component

- **WHEN** Tinfra adds a component for another technology
- **THEN** no new npm package is published

#### Scenario: SDK and Kit interoperate

- **WHEN** a lock written through one SDK is built or verified through the other or through the CLI
- **THEN** the result is the same

### Requirement: Installing and importing packages fetches no component

_Status: proposed. Policy: TINFRA-SPECIFICATION §11 (no implicit fetch) and §21.3._

Installing or importing any Tinfra package MUST NOT download, extract, build or cache a component, and MUST NOT run an install script to do so.

#### Scenario: Offline import

- **WHEN** a packed Tinfra package is installed and imported without network access and with an empty component cache
- **THEN** the import succeeds and no component file is created

### Requirement: The Go analyzer stays bundled

_Status: proposed. Policy: ADR 0023; `go-discovery-wasm` specification._

This change MUST NOT move the Go discovery analyzer out of the `tinfra` package or make Gin or Fiber discovery depend on a component download.

#### Scenario: Go discovery offline

- **WHEN** an installed `tinfra` discovers a Gin or Fiber source offline with an empty component cache
- **THEN** discovery uses the bundled analyzer as before
