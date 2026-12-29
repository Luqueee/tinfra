# Proposed 1.0 delta: Kit consumers ([D01–D02](../../plan.md), ADR 0024)

## ADDED Requirements

### Requirement: Render configurations against the canonical public entries

Kit and the project SDK SHALL render the proposed composition API and canonical imports for the declared capabilities. Rendering SHALL preserve deterministic output, explicit approval for edits, escaping, dependency order and existing protections against overwriting unrelated changes. Rendering SHALL NOT run a project, start services or install an SDK to discover import paths.

#### Scenario: Generate a mixed configuration

- **WHEN** an approved manifest uses a database, container engine, process, symbolic reference and HTTP client
- **THEN** the emitted configuration resolves against the installed entries for composition, resources, engines and protocols, without specialist imports from the root or reliance on workspace source paths

#### Scenario: A proposed edit has not been approved

- **WHEN** the configuration edit is declined or no approval is supplied
- **THEN** Kit leaves the existing configuration unchanged, including its imports and binding options

#### Scenario: Invoke the same operation through Kit and the SDK

- **WHEN** the supported project operation is loaded through Kit and the approved project SDK entry
- **THEN** the two exports reference the same implementation and return the same typed result without terminal side effects

#### Scenario: Prepare a web binding from eligible evidence

- **WHEN** an approved web configuration edit has one established target, command and fixed port under the existing Kit policy
- **THEN** the SDK and Kit emit a compatible service endpoint and `web.bind(driver)` with a single selected driver, leaving model selection and output-root resolution to the binding
- **AND** preparing configuration does not provision a browser, add an implicit proxy, run discovery, inject identifiers or assume consent for live observation; unsupported or ambiguous targets are reported, not guessed
