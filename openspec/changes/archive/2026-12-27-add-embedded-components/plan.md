# Add embedded components (foundation)

## Proposal

Tinfra will need to ship assets and WebAssembly inside its own npm package (Go analyzer, PGlite/Valkey, simulation engines). Today nothing carries non-JavaScript files or loads them. This change adds the smallest pipeline that does: declare, collect at build time, resolve from the installed package, compile and instantiate. No public API, no new package, no consumer migrated.

## Design

See [ADR 0022](../../../docs/decisions/0022-embedded-components.md). The maintainer approved the one new boundary, module `tinfra/infrastructure/embedded` (no module dependencies, `effectExecution`), on 2026-12-27.

## Compatibility

Additive. No entry point imports the module, so published JavaScript, cold import and optional dependencies are unchanged; the tarball gains only the module's declaration files. Without `embedded.json` the build output has no `dist/embedded`. No new dependency, postinstall or network access.

## Alternatives

| Alternative                               | Why not                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| Base64 inside the bundle                  | Larger, parsed on import, duplicated across chunks.                                |
| Separate `@tinfra/embedded` package       | No consumer outside `tinfra`; a new publish target and boundary for nothing.       |
| `new URL(..., import.meta.url)` per asset | Breaks when bundling moves the code into `chunks/`.                                |
| Declarations in TypeScript                | The build would execute package code; JSON is data and detects nothing implicitly. |
| `import` attributes / `.wasm` ESM imports | Not uniform across the supported Node and Bun; loads eagerly.                      |
| `src/embedded` or `runtime/embedded`      | Both parents are at the six-directory limit.                                       |

## Non-goals

Go analyzer migration, removal of platform packages, PostgreSQL/Valkey WASM, simulation engines, Rust or NAPI-RS, runtime adapters, remote download, component marketplace, public API.

## Verification

- Unit tests of the module (`packages/tinfra/test/infrastructure/embedded`) and of the collector (`tooling/distribution/test`).
- `bun run test:distribution`: a fixture package goes through collect, split bundle, pack, tarball inspection, install into an independent consumer and execution under Node and Bun.
- `bun run check:architecture`, `bun run check:specs`, `bun run verify:fast`.

## Tasks

### Phase 1: foundation

- [x] 1.1 Module `tinfra/infrastructure/embedded`: registry entry, handle, assets, WebAssembly loader, errors, unit tests and counter fixture (WAT source and binary).
- [x] 1.2 Collector for `embedded.json`, wired into the build, with tests for determinism, incremental changes, removal and invalid declarations.
- [x] 1.3 Distribution check with a fixture package installed from its tarball.
- [x] 1.4 Changeset and the checks under Verification.
