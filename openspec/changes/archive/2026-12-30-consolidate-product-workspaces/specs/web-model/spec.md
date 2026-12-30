# Specification Delta

## ADDED Requirements

### Requirement: Register generated web models with the installed client entry

This proposed change SHALL have generated web registrations augment `tinfra/web`, the same public module used by the typed web client. Generated registrations SHALL NOT require `@tinfra/web` or its former declarations to be installed. Existing ownership, saved-observation verification and live-consent guarantees remain unchanged.

#### Scenario: Consume a generated web registry outside the workspace

- **WHEN** an external fixture uses the generated model and registry with the installed candidate
- **THEN** its test receives the expected typed browser client without importing generated declarations in test code, and references to unknown pages or elements fail type checking
