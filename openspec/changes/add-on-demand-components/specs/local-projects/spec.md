# Specification Delta

## ADDED Requirements

### Requirement: Prepare exactly the declared components

Proposed under ADR 0012 and specification §9. `tinfra cache pull` SHALL inspect trusted project binding metadata, select all components by default or requested bindings and dependencies, deduplicate by content and provision without running providers, migrations, tests or server entries. Unknown selections and conflicts MUST fail before transfer. Cache inventory MUST NOT load project configuration.

#### Scenario: Preload CI for a selected service

- **WHEN** a selected service depends on two bindings sharing a component and an unrelated binding uses another component
- **THEN** only the shared component is provisioned once and a later offline acquisition of the selected graph needs no component network access

### Requirement: Present the same operations on the command line

Proposed. The CLI SHALL map `component {build,lock,verify,pack}` and `cache {list,pull,verify,remove,prune}` to SDK operations. It MUST reject invalid or ambiguous operands with guidance, preserve container `clean`, disclose identity and origin before download, report startup hits only in verbose mode, follow `cli-output` and propagate interruption and offline policy.

#### Scenario: Prepare and inspect a local archive

- **WHEN** a developer locks, builds, verifies and packs a local component with the CLI
- **THEN** the archive and digests match those obtained with the SDK or Kit on the same inputs and no publication occurs

#### Scenario: Diagnose an invalid cache

- **WHEN** `tinfra cache verify` detects a corrupt entry without a terminal
- **THEN** it exits unsuccessfully with plain diagnostics identifying the entry and corrective action, and it neither downloads nor deletes anything

#### Scenario: Explicit maintenance

- **WHEN** a user lists entries, removes a specific digest and runs `tinfra cache prune --older-than 30d`
- **THEN** the CLI reports the same removed and protected entries as the programmatic operations on equivalent stores
