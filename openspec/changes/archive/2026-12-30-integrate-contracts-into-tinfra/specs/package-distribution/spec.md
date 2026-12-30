## ADDED Requirements

### Requirement: Contracts ship within the Tinfra library

The `tinfra` package SHALL contain the contract implementation and expose the existing contract API through `tinfra/contracts`. Publicly usable contract types and values SHALL resolve from `tinfra` rather than `@tinfra/contracts`. The release SHALL NOT require or publish a separate `@tinfra/contracts` package. Existing public capability entries SHALL retain their behavior and interoperable contract types.

#### Scenario: Installing the library without a contract package

- **WHEN** a consumer installs the packed `tinfra` library without an `@tinfra/contracts` package
- **THEN** runtime imports and TypeScript declarations from `tinfra/contracts` and the existing capability entries resolve successfully

#### Scenario: Using existing contract capabilities

- **WHEN** a consumer builds an HTTP, RPC or web contract using `tinfra/contracts` and passes it to the relevant Tinfra capability
- **THEN** the contract is accepted and behaves as before

#### Scenario: Preparing alpha artifacts

- **WHEN** the local release candidate is built
- **THEN** it contains `tinfra`, `@tinfra/cli`, `@tinfra/kit`, `@tinfra/workspaces` and the existing Linux x64 and Darwin arm64 analyzer packages, with no `@tinfra/contracts` dependency or tarball
