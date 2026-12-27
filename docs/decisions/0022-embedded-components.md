# 0022 — Embedded components

Status: proposed.

## Context

Later work needs files and WebAssembly inside the `tinfra` package, usable without a manual install or a platform-specific release. The build emits split ESM, so code can run from `dist/` or `dist/chunks/`, and importing `tinfra` must stay free of I/O.

## Decision

**Declaration.** A package lists assets in `embedded.json`: `{ "assets": [{ "id", "kind", "path" }] }`, kind `text`, `json`, `binary` or `wasm`. It is data: the build never executes it.

**Build.** The distribution build validates every declaration before writing, then syncs `dist/embedded/{manifest.json,assets/<id>}`: files are rewritten only when bytes differ and undeclared ones are deleted. It runs on every build and is independent of the JavaScript bundle stamp, so an asset change rebuilds no JavaScript. The manifest is `{ "version": 1, "assets": [{ "id", "kind", "file", "size", "sha256" }] }`, ordered by id. `files: ["dist"]` already publishes it.

**Resolution.** `embedded(directory?)` returns a handle. Without a directory it walks up from its own module URL to the nearest `package.json` and uses `dist/embedded` there, so chunk depth and working directory do not matter. Nothing is read until an operation runs. Every read checks size and SHA-256.

```ts
const assets = embedded();
await assets.file('example-schema').json();
const instance = await assets.wasm('counter').instantiate({ imports: { host: { record } } });
```

**WebAssembly.** Standard `WebAssembly` APIs only. The handle caches compiled modules by digest, sharing in-flight compilations and dropping failed ones. Instances are never cached: each belongs to its caller and is released by garbage collection, since WebAssembly offers no disposal. Imports are only what the caller passes; absent ones are reported by name before linking.

**Boundary.** `tinfra/infrastructure/embedded` depends on no other module, so a consumer adds one registry edge to use it. It is written with Effect inside and Promises at its edge. It is not exported from the package.

## Consequences and limits

- A consumer who bundles `tinfra` into their own application moves the module out of its package; `tinfra` must stay external.
- Abort stops a caller's wait. It cannot interrupt running WebAssembly or an engine compilation; a consumer that needs a hard stop must run the instance in a worker and terminate it.
- Assets are read whole into memory. A very large engine may need streaming.
- Embedding third-party binaries requires shipping their notices; the collector does not gather them yet.

## Future adapters (not implemented)

An adapter takes a `WebAssembly.Module` or bytes from a handle and supplies its own imports and lifecycle; neither the manifest nor the loader changes.

- **Go.** Ship the `wasm_exec.js` of the same toolchain that built the module (they are version-locked); its `Go` class supplies the imports. The discovery analyzer uses `golang.org/x/tools/go/packages`, which runs the `go` command, and Go WASM cannot start processes. It needs a narrow Node host bridge passed as imports (run `go list` with fixed arguments, read files under the project root) and a change to how the analyzer obtains package data; vendored code is not patched.
- **Rust.** `wasm32-unknown-unknown` works with the loader as is; `wasm-bindgen` output needs its generated glue; `wasm32-wasip1` needs a WASI import object.
- **PostgreSQL and Valkey.** Emscripten-style builds need their JavaScript glue and data files as further assets, behind the existing resource ports.
- **Native executables.** A different kind: they need a file on disk with execute permission, so extraction and integrity rules must be designed then.
- **User components.** Would expose the declaration and handle as public API, which needs its own change.
