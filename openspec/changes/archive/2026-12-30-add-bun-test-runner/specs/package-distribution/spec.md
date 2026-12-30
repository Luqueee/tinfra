## ADDED Requirements

### Requirement: Bun runner subpath

`tinfra/bun-test` SHALL be a subpath of `tinfra` that loads `bun:test` only when imported. It SHALL add no dependency or peer dependency, and the `tinfra` entry point and the other subpaths SHALL keep loading on Node without Bun.

#### Scenario: A Node project that does not use Bun

- **WHEN** a project on Node imports `tinfra`, `tinfra/vitest` or `tinfra/node-test`
- **THEN** it loads without Bun installed

#### Scenario: A project that runs its tests with Bun

- **WHEN** a test file imports `bunTest` from `tinfra/bun-test` and runs under `bun test`
- **THEN** the import resolves to Bun's built-in `bun:test`
