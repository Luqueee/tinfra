# 0023 — Go discovery analyzer in WebAssembly

Status: proposed. The bundled analyzer is the default.

## Question

Can the Go analyzer of [ADR 0009](0009-go-source-architecture.md) ship inside `tinfra` as one WebAssembly artifact, with the same results and without patching third-party code, and replace the platform packages?

## Host dependencies of the analyzer

| Dependency                              | Where                                               | Under `js/wasm`                               |
| --------------------------------------- | --------------------------------------------------- | --------------------------------------------- |
| Package discovery (`go list`, `go env`) | `packages.Load` in `gosource.Load`, `ModulePackage` | Impossible: no subprocesses                   |
| Module resolution and dependency builds | inside `go list -export`                            | Stays in the host's Go toolchain              |
| Dependency types                        | compiler export data, read by `gcexportdata`        | Works: plain files                            |
| Type checking of analyzed packages      | `go/parser`, `go/types`                             | Works                                         |
| `go` on `PATH`                          | `exec.LookPath` in `gosource.Load`                  | Host concern                                  |
| Source files, symlinks, hashes          | `os.ReadFile`, `filepath.EvalSymlinks`              | Works through Node's `fs` (`wasm_exec.js`)    |
| Environment                             | `os.Environ` filtered for `go list`                 | Host applies the same filter                  |
| Target architecture                     | `go list` context                                   | Must come from the host, not `runtime.GOARCH` |

Only package discovery needs the host, and one `go list -export -deps` of the main package already describes every package the analyzer can ask for.

## Alternatives

| Strategy                                    | Verdict                                                                                                  |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| A. Host-provided `go list` metadata         | **Chosen**, with B. Public APIs only, no callback from WebAssembly to the host.                          |
| B. Loader seam inside the analyzer          | **Chosen**: the only shared change; framework analyzers stay as they are.                                |
| C. `GOPACKAGESDRIVER`                       | Not usable: `go/packages` runs the driver as a subprocess, and has no in-process driver API.             |
| C. `go/importer`                            | Works, but `gcexportdata` is what `go/packages` itself uses, so it keeps behaviour closer.               |
| Patched `x/tools/internal/gocommand`        | Rejected: permanent fork; also an arbitrary host command interface. Used only in the earlier experiment. |
| D. Ship sources and compile on the consumer | Rejected: the objective excludes consumer compilation.                                                   |

The cost of A: the analyzer owns the part of `go/packages` that turns `go list` output into type-checked packages (`internal/golist`).

## Decision

```mermaid
flowchart TD
  subgraph Native reference
    N1[analyzer binary] --> N2[go/packages] --> N3[go list / go env]
    N2 --> N4[parse, type check, analyze] --> N5[report]
  end
  subgraph Default
    H[Node host] --> L[go env, go list]
    H --> W[worker: analyzer.wasm]
    L --> W
    W --> T[list loader, parse, type check, analyze] --> R[report]
  end
```

- Gin and Fiber discovery runs the bundled analyzer. A source that sets `analyzer` runs that executable. There is no fallback from one to the other.
- The host runs two fixed Go commands, then one worker thread and Go runtime per analysis. At most `min(8, cores)` analyses run at once; the compiled module is reused.
- The adapter's `AbortSignal` stops the Go commands and terminates the worker. The host Go commands have 5 minutes, because `go list -export` compiles every dependency and a cold build cache takes longer than any analysis; the analysis in the worker has 30 seconds. Neither covers the wait for a slot. A native `analyzer` executable runs both steps in one process and has 5 minutes 30 seconds.
- The platform packages, their packaging and their release steps are removed. Published versions stay on npm. The native source stays as the reference of the differential tests.

## Toolchain compatibility

Four versions are independent: the Go that compiled the analyzer (1.27), the Go on the consumer's machine, `golang.org/x/tools` inside the analyzer (0.54.0) and the export data format the consumer's Go writes.

| Consumer Go | Result                                                                                  |
| ----------- | --------------------------------------------------------------------------------------- |
| 1.25.0      | `go test ./...` passes; one fixture that needs Go 1.27 is skipped                       |
| 1.27.4      | `go test ./...` passes                                                                  |
| 1.27.5      | One discovery with a distribution package of Go                                         |
| 1.28rc1     | `go test ./...` passes; two import-cycle cases are skipped, rc1 crashes on them         |
| Newer       | Untested. Unreadable export data fails naming the toolchain and the range 1.25 to 1.28. |

`x/tools` 0.51.0 could not read the Go 1.28 format; 0.54.0 reads it through the same public API. `gcexportdata.NewReader` is deprecated and reading compiler archives ends in Go 1.29. A module declaring a `go` version newer than the analyzer's build is rejected, as by the native analyzer: rebuild with each new Go release.

## Distribution

- `bun run build` compiles the analyzer when a suitable Go is on `PATH` and skips it while its inputs are unchanged. Without one it warns, removes the analyzer files and succeeds.
- Release verification (`test:distribution`, `verify-release.sh`, CI) rejects a `tinfra` tarball whose analyzer is missing, damaged, built from other sources or without its licences. A distribution package of Go without `LICENSE` in `GOROOT` can build but not release.
- Consumers compile and download nothing, and Tinfra runs no install script.

## Measurements

Ryzen 7 9700X (16 threads), Linux x64, Go 1.27.4, Node 26.15.0 / Bun 1.5.0. Pairs are Node / Bun. Both analyzers are called through `ginSourceImporter.load` on `tests/projects/methods/gin-app`. Cold includes importing the library; warm is the median of 15 further calls.

| One analysis         | WASM      | Native    |
| -------------------- | --------- | --------- |
| Cold (ms)            | 270 / 209 | 183 / 180 |
| Warm (ms)            | 87 / 76   | 46 / 46   |
| Resident memory (MB) | 183 / 184 | 111 / 73  |

| 48 concurrent analyses     | Unbounded   | At most 8  |
| -------------------------- | ----------- | ---------- |
| Node wall (ms) / peak (MB) | 1073 / 989  | 1126 / 437 |
| Bun wall (ms) / peak (MB)  | 1526 / 1233 | 993 / 362  |

200 repeated analyses showed no memory growth.

The analyzer's own memory grows with the number of routes and packages, as the native one's does:

| Project                   | WebAssembly linear memory, time | Native peak RSS |
| ------------------------- | ------------------------------- | --------------- |
| `gin-app`                 | 17–21 MiB, about 0.1 s          | not measured    |
| 100 packages, 10 routes   | 51.5 MiB, 0.23 s                | 55 MiB          |
| 100 packages, 1000 routes | 510 MiB, 3.7 s                  | 461 MiB         |

| Size                                         | Bytes                  |
| -------------------------------------------- | ---------------------- |
| `analyzer.wasm` raw / gzip                   | 10,590,688 / 2,819,495 |
| `tinfra` tarball without / with the analyzer | 514,038 / 3,399,297    |
| Retired tarball `linux-x64` / `darwin-arm64` | 4,898,111 / 4,579,318  |

## Compatibility with the native analyzer

The differential tests compare both loaders in `go test` (existing Gin and Fiber cases, groups, local and replaced modules, generics, aliases, embedded structs, parameters, tags, broken and missing dependencies, invalid `go.mod`, cycles, Unicode paths) and the native executable against the Node host (fixtures, concurrency, errors). Reports and diagnostics match, except:

- Loading is sequential, so which edge of an import cycle is reported, and FileSet offsets, can differ from a parallel native load.
- Absolute import paths on broken packages are not rewritten.
- Cancellation error text differs.

| Platform                                                   | State                                                            |
| ---------------------------------------------------------- | ---------------------------------------------------------------- |
| Linux x64 and Windows x64, Go 1.25.0 and 1.27.4, Node, Bun | CI job `go-wasm` passes (installed tarball)                      |
| Linux arm64, Go 1.27.4, Node, Bun                          | CI job `go-wasm` passes (installed tarball)                      |
| macOS arm64, Go 1.27.4, Node, Bun                          | Job `go-wasm` of the daily `nightly.yml` run (installed tarball) |
| macOS x64                                                  | Not configured; had no native package                            |

## Limitations

- Bun 1.5.0 cannot terminate a worker looping in WebAssembly without calling into JavaScript; Node can. The host stops waiting after 5 seconds and the thread keeps a core busy until the process exits. A child process per analysis would stop it but raised Bun startup from about 4 ms to 69 ms. Not observed with this analyzer.
- Windows paths are mapped to a virtual `/C:/…` form and tested only with simulated input. Network (UNC) paths are rejected: a `GOCACHE` or `GOMODCACHE` on a share needs an explicit `analyzer`.
- Slower than the native analyzer (about 1.7–1.9 times warm) and uses more memory.
- With a version manager whose shim is the first `go` on `PATH`, discovery is not cached. This predates the change.
- Go 1.28rc1 `go list -export` overflows its stack on import cycles, natively too, and serves stale export data after a dependency changes ([go.dev/issue/83256](https://go.dev/issue/83256)).

## Maintenance

- On every `x/tools` upgrade, compare `internal/golist` with `go/packages`' `golist.go` and `packages.go`, and run the tests with the oldest and newest consumer Go (`TINFRA_GO_CONSUMER_BIN`).
- On every Go release, rebuild with it, then update `supportedGo` in `internal/gosource/source.go` and the CI toolchains. Go 1.29 removes compiler-archive reading: revisit the loader before claiming it.

## Before releasing

A maintainer removes the npm trusted-publisher setup of the two retired packages.
