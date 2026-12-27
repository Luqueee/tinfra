## ADDED Requirements

### Requirement: Import scalar query parameters with explode false

The OpenAPI importer SHALL accept `explode: false` on a query parameter whose resolved schema is a scalar, and omit `explode` from the portable parameter because the wire form is the same. It SHALL reject `explode: false` on an array query parameter, because the client does not write comma-separated query lists, and SHALL keep rejecting a non-boolean `explode` or a `style` other than `form`.

#### Scenario: Scalar with explode false

- **WHEN** a query parameter with `explode: false` has a string, integer, number or boolean schema, directly or through `$ref`
- **THEN** generation succeeds and the client sends the value as `name=value`

#### Scenario: Array with explode false

- **WHEN** a query parameter with `explode: false` has an array schema, directly or through `$ref`
- **THEN** generation fails saying that `explode: false` is supported only for scalars
