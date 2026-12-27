## MODIFIED Requirements

### Requirement: Select supported framework operations

The built-in discovery adapters SHALL support the documented static subsets of Express, Fastify, Fiber and Gin, with selected operation methods defaulting to POST where omitted.

#### Scenario: Discover Fastify schema declarations

- **WHEN** a selected supported Fastify route declares a numeric 2xx response schema
- **THEN** discovery reads its declared JSON schemas without executing the handler

#### Scenario: Reject unsupported Fastify behavior

- **WHEN** a selected route depends on unsupported hooks, shared schemas, third-party plugins or dynamic routes
- **THEN** discovery rejects it instead of inferring their behavior

#### Scenario: Analyze Go source

- **WHEN** a Fiber or Gin source cache miss is analyzed
- **THEN** discovery requires a local Go 1.25 or newer toolchain, although the analyzer itself ships with `tinfra`
