## Purpose

Internal foundation that carries static files and WebAssembly modules inside a Tinfra npm package and loads them on demand. It has no public API: these requirements bind the build pipeline and the internal module that later consumers use. All requirements are proposed by this change (ADR 0022).

## ADDED Requirements

### Requirement: Assets are declared explicitly

A package SHALL declare embedded assets in `embedded.json` at its root, each with a unique kebab-case `id`, a `kind` (`text`, `json`, `binary` or `wasm`) and a `path` relative to the package root.

#### Scenario: Declared asset

- **WHEN** a package declares an existing file under a new `id`
- **THEN** the build embeds it under that `id`

### Requirement: Invalid declarations fail the build

The build MUST validate every declaration before writing and fail, naming it, when it is malformed, repeats an id, or its file is missing, outside the package root or not valid for its kind. A declaration marked `optional` whose file is absent SHALL be left out instead.

#### Scenario: Optional file absent

- **WHEN** an `optional` declaration names a file that does not exist
- **THEN** the build succeeds without that asset

#### Scenario: Content does not fit the kind

- **WHEN** a `text` or `json` file is not valid UTF-8, a `json` file does not parse, or a `wasm` file does not validate
- **THEN** the build fails naming the `id` and the path

#### Scenario: Duplicate identifier

- **WHEN** two declarations use the same `id`
- **THEN** the build fails naming the `id` and writes no embedded output

#### Scenario: Missing or escaping path

- **WHEN** a declared path does not exist or resolves outside the package root
- **THEN** the build fails naming the `id` and the path

### Requirement: The build emits deterministic embedded output

The build SHALL copy declared assets to `dist/embedded/assets/<id>` and describe them in `dist/embedded/manifest.json` with id, kind, file, size and SHA-256, ordered by id. It MUST NOT encode assets into JavaScript. A package without declarations SHALL get no `dist/embedded`.

#### Scenario: Incremental update and removal

- **WHEN** a declared file changes, or a declaration is added or removed, and the package is built again
- **THEN** `dist/embedded` matches the declarations exactly, with no obsolete file

#### Scenario: Nothing changed

- **WHEN** the package is built twice without changes
- **THEN** the second build rewrites no embedded file

### Requirement: Assets resolve from the installed package

The module SHALL resolve assets from the installed package that contains it, independently of the working directory, the location of the JavaScript chunk that runs and the repository sources. It MUST read the manifest and assets only when an operation asks for them, and MUST NOT write or extract files.

#### Scenario: Installed consumer in another directory

- **WHEN** a packed package is installed in an independent project and an asset is read under Node or Bun from an unrelated working directory
- **THEN** the declared bytes are returned

#### Scenario: Creating a handle

- **WHEN** a handle is created and no operation is called
- **THEN** no file is read and no WebAssembly is compiled

### Requirement: Asset failures are structured

A failed operation SHALL reject with an `EmbeddedError` carrying a `reason` and, when one asset is involved, its id: an unreadable or invalid manifest, an unknown id, a missing file, a size or SHA-256 mismatch, undecodable text or JSON, or a kind that does not fit the operation.

#### Scenario: Corrupted asset

- **WHEN** an installed asset no longer matches its manifest digest
- **THEN** reading it rejects with reason `integrity` naming the asset

### Requirement: WebAssembly compiles once and instantiates independently

The module SHALL compile a WebAssembly asset on first use, share one compilation between concurrent and later requests for identical bytes on the same handle, and create a new instance with its own state on every instantiation, using only the imports the caller supplies. A failed compilation MUST NOT be cached. It MUST NOT assume any ABI or runtime (Go, Rust, WASI, Emscripten). The caller owns each instance; releasing its references releases it.

#### Scenario: Independent instances

- **WHEN** two instances of a counter are created and one is incremented
- **THEN** the other still reads its initial value

#### Scenario: Missing or wrong import

- **WHEN** a required import is absent or has the wrong type
- **THEN** instantiation rejects with reason `link`; an absent import is named

#### Scenario: Trap

- **WHEN** a module traps in its start function, or an export traps
- **THEN** instantiation rejects with reason `start`, or the export throws the native `WebAssembly.RuntimeError` respectively

#### Scenario: Retry after failure

- **WHEN** compilation or instantiation fails and the same asset is requested again
- **THEN** the operation is attempted again

### Requirement: Cancellation stops waiting, not running WebAssembly

Operations SHALL accept an `AbortSignal` and reject with its reason when aborted. Aborting one caller MUST NOT fail another that shares a compilation. Synchronous WebAssembly execution and an engine compilation already started cannot be interrupted.

#### Scenario: One of two waiters aborts

- **WHEN** two callers await the same compilation and one aborts
- **THEN** it rejects with the abort reason and the other receives the module
