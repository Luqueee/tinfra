# Plan

## Scope and decisions

The OpenAPI importer rejects any query `explode` other than `true`, although for a scalar `explode: false` does not change the wire form. Accept it for scalars only, decided on the resolved schema, and omit it from the portable model so the `explode?: true` types and public API stay as they are. Arrays with `explode: false` stay rejected; comma-separated query lists are out of scope. No new module, package or public API.

## Phase 1: Accept explode false on scalar query parameters

**Contracts:** importer `parameter` in `sources/compiler/importers/openapi`.

**Tests:** importer unit tests for scalar and array, direct and through `$ref`, `explode: true` and a non-boolean `explode`.

- [x] 1.1 Accept the scalar case, with tests, README and a changeset.
- [x] 1.2 `bun run verify:fast` and applicable checks; report unverified paths.
