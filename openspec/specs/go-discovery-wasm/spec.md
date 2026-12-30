# go-discovery-wasm Specification

## Purpose

The Go discovery analyzer ships as WebAssembly inside the `tinfra` package, so Gin and Fiber sources are analyzed without any platform-specific package or consumer compilation. See ADR 0023.

## Requirements

### Requirement: The bundled analyzer is the default

Discovery SHALL run the bundled WebAssembly analyzer unless the source sets an `analyzer` executable. It MUST NOT fall back to another implementation when the bundled analyzer fails.

#### Scenario: Default behaviour

- **WHEN** a Gin or Fiber source sets no `analyzer`
- **THEN** discovery runs the bundled analyzer without any platform analyzer package

#### Scenario: Explicit executable wins

- **WHEN** the source sets `analyzer`
- **THEN** discovery runs that executable

#### Scenario: Missing or corrupted analyzer

- **WHEN** a bundled analyzer file is absent or fails its integrity check
- **THEN** discovery fails naming the problem

### Requirement: Reports match the native analyzer

For the same sources, toolchain and selections, the bundled analyzer SHALL produce the report and the analysis diagnostics that the native analyzer built from the same source produces.

#### Scenario: Supported route

- **WHEN** both analyzers analyze the same Gin or Fiber module
- **THEN** their reports are byte-identical

#### Scenario: Unsupported construct

- **WHEN** the native analyzer rejects a source with a located diagnostic
- **THEN** the bundled analyzer fails with the same diagnostic

### Requirement: The host runs only fixed Go commands

The host SHALL run only `go env` and `go list` with fixed arguments, the module root as working directory and the same Go environment restrictions as the native analyzer. Data produced by the analyzed project or the WebAssembly module MUST NOT select a command or add an argument. The analyzer MUST NOT download a toolchain.

#### Scenario: Missing Go toolchain

- **WHEN** no `go` executable is available
- **THEN** discovery fails saying that Go is required

#### Scenario: Unsupported toolchain

- **WHEN** the local toolchain produces compiler data the analyzer cannot read
- **THEN** discovery fails naming the toolchain version and what is supported, without inferring a partial result

### Requirement: Each analysis is isolated and cancellable

Every analysis SHALL run in its own Go runtime outside the caller's JavaScript context, honour `AbortSignal` from the adapter's discovery context, bound captured output, and leave the caller's arguments, environment, globals and exit status unchanged.

#### Scenario: Cancellation

- **WHEN** the signal aborts while Go commands or the analysis are running
- **THEN** they are terminated, discovery fails, no process or worker stays behind and nothing is cached

#### Scenario: Concurrent analyses

- **WHEN** several analyses run at once and one is cancelled
- **THEN** each of the others returns the report for its own sources

### Requirement: Published packages carry the analyzer

A published `tinfra` package SHALL contain the analyzer, its matching `wasm_exec.js`, its host script and their licences. Release verification MUST fail when any of them is missing. Installing the package MUST NOT compile or download anything.

#### Scenario: Release without the analyzer

- **WHEN** release verification inspects a `tinfra` tarball without the analyzer
- **THEN** it fails

#### Scenario: Independent consumer

- **WHEN** a consumer installs the packed packages and discovers a Gin source
- **THEN** discovery succeeds with no platform analyzer package and no install script of Tinfra

### Requirement: The analyzer participates in caching

The source fingerprint SHALL identify the analyzer that would run, so that changing the bundled analyzer or switching to an explicit executable invalidates cached discovery.

#### Scenario: Analyzer changes

- **WHEN** the bundled analyzer of an upgraded package differs
- **THEN** cached discovery is not reused

### Requirement: Compiling dependencies does not count against the analysis limit

The host `go env` and `go list`, which compiles the dependencies, SHALL share a 5 minute limit, and the analysis that follows SHALL have its own 30 second limit. An explicit `analyzer` executable runs both steps itself and SHALL have 5 minutes 30 seconds. A failure at a limit MUST name the step and the limit.

#### Scenario: Cold Go build cache

- **WHEN** `go env` and `go list` take longer than 30 seconds but less than 5 minutes
- **THEN** discovery continues to the analysis

#### Scenario: A step exceeds its limit

- **WHEN** the Go commands, the analysis or the explicit executable exceed their limit
- **THEN** they are terminated and discovery fails naming that step and its limit
