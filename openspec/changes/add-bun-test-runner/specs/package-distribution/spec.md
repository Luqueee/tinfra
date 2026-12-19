## ADDED Requirements

### Requirement: The Bun runner integration is a subpath of the library

`tinfra/bun` SHALL be a subpath of `tinfra` that imports `bun:test` only when imported. A project that does not use Bun SHALL NOT need it installed.

#### Scenario: Declaring tests with Bun

- **WHEN** a test file imports `bunTest` from `tinfra/bun` and calls `lq.test(bunTest)`
- **THEN** it runs under `tinfra test --runner=bun`
