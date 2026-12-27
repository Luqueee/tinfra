# Plan

## Scope and decisions

Projects that write their APIs in TypeSpec can point `source.openapi.files` (and `importOpenApi`) at a `.tsp` file. It is compiled with the official compiler and OpenAPI emitter and handed, in memory, to the existing OpenAPI importer: no parser of our own, no new module, package entry point, source kind or public type.

The compiler uses top-level await and must be the copy the file resolves, so a child process imports it, as the Vitest runner does. `tspconfig.yaml` is not read. The child is killed by `spawn`'s `signal` and `timeout` (60 s) instead of an Effect scope: the `openapi` importer module is not a registered `effectExecution` boundary and this change does not register one. TypeSpec sources are not cached, since only compiling tells which files and libraries were read. Depends on `accept-scalar-explode-false`: TypeSpec emits `explode: false` on scalar query parameters.

Approved by the maintainer on 2026-12-27: `@typespec/compiler` and `@typespec/openapi3` as optional peer dependencies (with `@typespec/http` and `@typespec/openapi` as development dependencies for tests) and both peers in `externalDependencies` of `tooling/policies/registry.json`. Nothing else in the policy changes.

## Phase 1: Compile TypeSpec documents

**Contracts:** importer `importOpenApi` and the `openapi` source fingerprint.

**Tests:** a minimal TypeSpec project: import, compile error, comma-separated query array, missing compiler, a changed imported file, abort and time limit.

- [x] 1.1 Compile `.tsp` documents, with tests, documentation and a changeset.
- [x] 1.2 `bun run verify:fast` and applicable checks; report unverified paths.
