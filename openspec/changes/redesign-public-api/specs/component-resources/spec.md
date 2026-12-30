# Proposed 1.0 delta: component resource public names ([D01](../../plan.md))

## MODIFIED Requirements

### Requirement: One declaration for every component resource

Tinfra SHALL provide `defineComponentResource({ name, component, entry?, outputs, inputs?, ready?, migrate?, ...drivers })` from `tinfra/adapters`. Third-party and local component resources MUST use it and behave like other resources in binding, lifecycle and drivers.

#### Scenario: A local third-party resource

- **WHEN** a project declares a resource over its own component and binds it
- **THEN** `ref` to its outputs, readiness, release and `fresh` behave as for any resource, without registration inside Tinfra

### Requirement: Fresh component instances are independent

A component resource SHALL support `fresh: 'test'` and `fresh: 'suite'` with the existing environment-lifecycle semantics. Each instance MUST have its own process, outputs and private writable `directory`, removed on release. A component MUST NOT write among its cached files; `conformance.componentResource` SHALL fail one that does.

#### Scenario: Two fresh instances

- **WHEN** two concurrent tests of a `fresh: 'test'` binding write the same key or table
- **THEN** each reads only its own data, both endpoints differ, and both instances are released when their tests end

#### Scenario: Nothing persists

- **WHEN** a resource is released and acquired again
- **THEN** the new instance has no data from the previous one and the cached component is unchanged
