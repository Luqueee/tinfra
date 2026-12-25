## ADDED Requirements

### Requirement: Import JSON suffix response media types

Proposed, not implemented. The OpenAPI importer SHALL accept a response whose only media type is `application/json` or an `application/*+json` type, such as `application/problem+json`, and import its schema as a JSON response. It SHALL keep rejecting other media types and responses that declare more than one. Request bodies SHALL remain `application/json` only, because the client sends that type.

#### Scenario: Problem Details response

- **WHEN** an operation declares a `409` response with only `application/problem+json`
- **THEN** generation succeeds and the client validates and decodes that body as JSON

#### Scenario: Non-JSON response

- **WHEN** a response declares `text/plain` or `application/xml`
- **THEN** generation fails naming the unsupported field

#### Scenario: Several media types

- **WHEN** a response declares both `application/json` and `application/problem+json`
- **THEN** generation fails, because one schema cannot be chosen
