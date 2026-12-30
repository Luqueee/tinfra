# Specification Delta

## MODIFIED Requirements

### Requirement: The `tinfra` package is only the library

The proposed `tinfra` library SHALL own project primitives, resource and client adapters, and reusable programmatic project operations. It SHALL NOT depend on CLI or Kit. Importing the root SHALL NOT load CLI, Kit, parsers, generators, runners or concrete providers. Root public declarations SHALL resolve without optional runners, native helpers or third-party adapters installed.

#### Scenario: A project that only uses the library

- **WHEN** a project installs only `tinfra`, imports it and runs a basic HTTP test with `tinfra/node-test`
- **THEN** it succeeds without loading unrelated browser, container, database, parser or generator dependencies or accessing the network to provision them

#### Scenario: Declarations stay self-contained

- **WHEN** a consumer type-checks Tinfra's root declarations without optional runners, native helpers or third-party adapter packages installed
- **THEN** its Tinfra imports compile without referring to removed Tinfra packages or undeclared dependencies

#### Scenario: Select a feature whose dependency is absent

- **WHEN** a programmatic caller selects a third-party feature without its required dependency
- **THEN** the feature reports the missing dependency through its normal error contract, and unrelated capabilities keep working

## ADDED Requirements

### Requirement: Install the built-in adapter dependencies with Tinfra

Installing the proposed library SHALL install the JavaScript SDKs and tooling needed for built-in adapters, configuration loading and standalone generation without a separate install command. Installation SHALL NOT download browsers or modify the operating system. Third-party adapters, project-selected Vitest and the platform-native Go helpers retain their existing installation contracts.

#### Scenario: Install Tinfra in a clean project

- **WHEN** a project installs packed `tinfra` with npm, pnpm or Bun without SDKs in its manifest
- **THEN** Playwright, Puppeteer, database and container SDKs and project tooling resolve from Tinfra without installing CLI, Kit, Vitest or a platform Go helper or downloading browsers
