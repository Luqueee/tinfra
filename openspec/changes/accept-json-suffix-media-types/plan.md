# Plan

## Scope and decisions

APIs that report errors as Problem Details (RFC 9457) use `application/problem+json`, which the OpenAPI importer rejects, although the HTTP client already accepts any `application/*+json` response. Widen the importer for responses only. No new module, package or public API.

The portable contract does not record the media type, so OpenAPI emitted from an imported contract writes `application/json`. Accepted: `source.openapi` contracts keep their own document as the authority.

## Phase 1: Import JSON suffix responses

**Contracts:** importer `response` in `sources/compiler/importers/openapi`.

**Tests:** importer unit tests for the accepted, non-JSON and several-types cases; a generated client decoding a `problem+json` failure.

- [ ] 1.1 Accept one `application/*+json` response media type, with tests, README and a changeset.
- [ ] 1.2 `bun run verify:fast` and applicable checks; report unverified paths.
