# Plan

## Scope and decisions

Add a thin optional Drizzle client factory for the existing binding factory port. It uses the existing PostgreSQL resource, migration command and isolation lifecycle; no new module or package is needed. The maintainer requested and approved this API. ADR 0013 and the database-driver and database-isolation capabilities continue to apply.

## Phase 1: Typed isolated Drizzle client

**Contracts:** Export a schema-inferred PostgreSQL Drizzle client factory from `tinfra`.

**Tests:** Type inference, disposal, effective isolated URL and PostgreSQL migrations with real integration where available.

- [x] 1.1 Implement the optional client factory, peer dependencies, tests and user documentation.
- [ ] 1.2 Run focused verification and applicable repository checks; report any unverified paths.
