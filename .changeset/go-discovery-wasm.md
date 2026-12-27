---
'tinfra': minor
---

Gin and Fiber discovery now runs an analyzer bundled inside `tinfra` as WebAssembly, on your machine. You no longer install or compile a platform analyzer package: `tinfra` and `@tinfra/cli` no longer depend on `@tinfra/discovery-go-*`, and you can remove those packages from your project. A local Go toolchain (1.25 or newer) is still required to discover a Go project. A source that sets `analyzer` still runs that executable. `resolveGoAnalyzer()` without a path now fails, because no platform package is published.
