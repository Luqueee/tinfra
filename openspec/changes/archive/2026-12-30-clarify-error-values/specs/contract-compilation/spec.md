## MODIFIED Requirements

### Requirement: Import the supported OpenAPI subset

The compiler SHALL import the documented OpenAPI 3.1 subset into portable HTTP contracts and reject unsupported features rather than silently ignoring them.

#### Scenario: Import supported operations

- **WHEN** a document contains supported GET, POST, PUT, PATCH or DELETE operations with named scalar path, query or header parameters, supported query arrays, JSON bodies and explicit numeric responses
- **THEN** the importer produces portable operations retaining parameter locations, requiredness and schema references

#### Scenario: Reject unsupported serialization

- **WHEN** a document uses cookie parameters, unsupported serialization styles, non-JSON bodies, security declarations or remote references
- **THEN** import fails rather than silently omitting those features

#### Scenario: Ignore descriptive parts on request

- **WHEN** the caller passes `ignore` with any of `extensions`, `security` or `headers`
- **THEN** only those parts (`x-*` fields; `security` and `components.securitySchemes`; response `headers` and `components.headers`) are dropped before import, property names, examples and enum values that look like extensions are kept, and every other unsupported feature still fails

#### Scenario: Keep keywords next to a `$ref`

- **WHEN** a schema has `$ref` together with other keywords
- **THEN** the importer keeps both as an `allOf` of the reference and the sibling keywords

#### Scenario: Raise the slice limits explicitly

- **WHEN** a document exceeds 20 operations or 128 schemas
- **THEN** import fails unless the caller passes larger `limits`, and the message has the operation and schema counts of the document, the limits and the `limits` value that raises each exceeded one

#### Scenario: Import `format` as an annotation

- **WHEN** a schema uses `format`
- **THEN** it is kept in the contract and clients do not assert it
