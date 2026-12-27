# Ship the Go discovery analyzer as WebAssembly

## Proposal

Platform analyzer packages exist for two targets only (`linux-x64`, `darwin-arm64`) and each needs its own release. The same analyzer, built for WebAssembly, ships inside `tinfra` and becomes the default; the platform packages are retired.

## Design

See [ADR 0023](../../../docs/decisions/0023-go-discovery-wasm.md). Depends on `add-embedded-components`.

The maintainer approved on 2026-12-27: the module edge `tinfra/sources/go/helper` → `tinfra/infrastructure/embedded`, `effectExecution` on the helper module, `embedded.json` as a package root entry, and retiring the platform packages with their packaging and release steps.

## Compatibility

- Configuration, report version and the explicit `analyzer` option are unchanged.
- `tinfra` and `@tinfra/cli` no longer depend on `@tinfra/discovery-go-*`. Published versions stay on npm.
- `resolveGoAnalyzer()` without a path no longer finds a platform package and fails saying so.
- The native analyzer source stays as the reference of the differential tests.

## Non-goals

Unpublishing released packages, publishing, a worker pool or a new cache, removing the native source.

## Verification

- `gofmt`, `go vet`, `staticcheck`, `go test ./...` in `packages/tinfra/analyzer`.
- Differential, cancellation, concurrency and toolchain compatibility tests.
- Clean and incremental builds, tarball inspection, independent consumer under Node and Bun, `publint`, `attw`.
- `bun run verify:fast`, `bun run test:distribution`.

## Tasks

### Phase 1: proof of concept

- [x] 1.1 Loader seam in `gosource`, loader over `go list` output, WebAssembly entry point and native differential tests.
- [x] 1.2 Node host: fixed Go commands, worker, cancellation, selection and fingerprint.
- [x] 1.3 Build, licences, consumer check and native/WebAssembly differential tests.
- [x] 1.4 Measurements and recommendation in ADR 0023.

### Phase 2: production

- [x] 2.1 Independent review of the loader, toolchain compatibility and Windows paths.
- [x] 2.2 Independent review of the host, cancellation through adapters, memory.
- [x] 2.3 Release build, default switch, platform package retirement, CI matrix.
- [x] 2.4 Documentation, changesets and final verification.
- [ ] 2.5 `go-wasm` and `integration` CI jobs green on every platform (needs a pushed branch).
