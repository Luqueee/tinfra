## ADDED Requirements

### Requirement: A checkout runs its own CLI

When the `tinfra` package runs from a checkout of the Tinfra repository and the CLI beside it is built, the launcher SHALL run that CLI instead of resolving the published one, so unreleased changes of the library and the CLI run together. An installed package SHALL keep resolving the published CLI.

#### Scenario: Linked from a checkout

- **WHEN** a project links `tinfra` from a checkout whose `packages/cli` is built
- **THEN** the `tinfra` command runs that CLI with the same Node and environment, without consulting the registry

#### Scenario: Installed from the registry

- **WHEN** `tinfra` is installed in `node_modules` and a different package named `cli` sits beside it
- **THEN** the launcher ignores it and resolves the matching published `@tinfra/cli` as before
