# component-distribution Specification

## Purpose

Define how a component is declared, built, locked, verified, packed and published as reproducible JavaScript, WebAssembly and data files, independently of npm packages and of any language.

## Requirements

### Requirement: A component declaration is pure

`defineComponent({ id, source, manifest })` SHALL only describe a component. Importing or evaluating a declaration MUST NOT read files, open connections, start processes, compile WebAssembly or write anything. External authors SHALL be able to declare and use their own components through public exports, without publishing to Tinfra or any registry.

#### Scenario: Importing a declaration

- **WHEN** a module that declares components is imported offline with an empty cache
- **THEN** the import succeeds without file, network or process activity

#### Scenario: A component written outside Tinfra

- **WHEN** an external project declares a component over its own files
- **THEN** it locks, builds, verifies and packs it locally without any publication or Tinfra release

### Requirement: Sources deliver bytes of exact artifacts

A source SHALL implement `ComponentSource.fetch(artifact, context): Promise<ReadableStream<Uint8Array>>` for an exact artifact. The built-in sources SHALL be `npmRegistry()` (registry tarball checked against a pinned SHA-512), `jsdelivr()` (published files of an exact version), `localFiles()` and `httpArtifacts()`; npm and jsDelivr MUST reject ranges and tags. Custom sources SHALL use the same contract.

#### Scenario: npm tarball integrity

- **WHEN** the downloaded tarball does not match the pinned SHA-512
- **THEN** the operation fails before any entry is extracted

#### Scenario: Transformed CDN content

- **WHEN** an artifact names a jsDelivr path that is generated on request, such as `+esm`, `.min.js` or `.min.css`
- **THEN** it is rejected

### Requirement: A source is transport and grants no trust

Bytes from any source MUST pass the same integrity, limit and extraction checks. Fetching SHALL happen only during an explicit operation and honor cancellation. The built-in network sources SHALL use https (http only to loopback) and refuse credentials in URLs. Credentials, headers and queries MUST NOT appear in errors, locks or manifests.

#### Scenario: Private source

- **WHEN** a custom source streams an artifact from a private store
- **THEN** the result passes the same checks and has the same identity as the same content from a public source

### Requirement: The build generates a versioned manifest

The build SHALL generate manifest version 1 recording the component id, version and content identity, the declared runtime packages with exact versions, every file's logical path, size and SHA-256, the entry and its runtimes, the target when declared, and licenses and notices. An unknown manifest version MUST be rejected.

#### Scenario: Unknown version

- **WHEN** a manifest declares an unsupported version
- **THEN** it is rejected

### Requirement: The manifest defines content identity

Content identity SHALL be the full SHA-256 of a canonical encoding of the sorted runtime package versions, logical paths, file sizes and hashes, and target when applicable. It MUST NOT depend on transport, source location, archive encoding, timestamps or the Tinfra version.

#### Scenario: Same content, different transport

- **WHEN** identical content is obtained from a registry, a local directory and a packed release, or with another Tinfra version
- **THEN** the content identity is the same

#### Scenario: Content changes

- **WHEN** any file byte, logical path, runtime package version or target changes
- **THEN** the content identity changes

### Requirement: Components are locked to a complete runtime closure

`lock` SHALL record in `components.lock` a digest of each declaration, which covers its declared runtime packages, and the name, size and SHA-256 of every input. Build, verify and pack MUST use only locked inputs, and only `lock` SHALL change the file. A first-party component built from sources SHALL have a `recipe.json` that pins its toolchain and compiles them twice to the same bytes.

#### Scenario: Lock drift

- **WHEN** the declaration no longer matches `components.lock`
- **THEN** build fails with `lock-drift` naming the component and leaves the lock unchanged

#### Scenario: Compiled output drift

- **WHEN** compiling a first-party component's committed sources with its pinned toolchain gives different bytes between two builds, or bytes other than the locked ones
- **THEN** the release is not prepared and the lock is unchanged

### Requirement: Components are self-contained

No operation SHALL run package installation or lifecycle scripts. Build and verify MUST reject a static import that neither the component's files nor the runtime's built-ins satisfy, and a non-literal `import()`. Running a component MUST NOT install dependencies, import a package from the project, a parent directory or a global location, or rely on Bun auto-install.

#### Scenario: Missing dependency

- **WHEN** a component's code imports a package that is not in its locked content, even one installed in the consuming project
- **THEN** the import is not satisfied from the environment, and build, verification or loading fails naming it

#### Scenario: Install script

- **WHEN** a locked npm package declares an install script
- **THEN** the script is not run

### Requirement: Authoring operations are local

`lock`, `build`, `verify` and `pack` SHALL be available to every author through both the SDK and the CLI with the same results, without publication. Failures MUST name the component and MUST NOT leave partial output presented as complete.

#### Scenario: Local failure

- **WHEN** a build fails midway
- **THEN** the error names the component and no output is presented as complete

### Requirement: Build, verify and pack are reproducible

Unchanged locked inputs MUST produce identical files, manifest and identity. Verify SHALL check the manifest, the lock and every file's size and SHA-256 without executing component code. Pack SHALL produce one deterministic archive carrying the manifest, files and license notices, and a `<id>-<version>.json` descriptor that names it.

#### Scenario: Rebuild

- **WHEN** the same locked inputs are built and packed twice in different directories
- **THEN** the manifests and archives are byte-identical

#### Scenario: Tampered file

- **WHEN** a built file differs from the manifest
- **THEN** verify fails naming the component and the file

### Requirement: Archive extraction is safe and bounded

Extraction MUST reject absolute or escaping paths, links and special entries, duplicate or case-colliding paths, non-canonical archives, and content over the limits on compressed size, expanded size, entry count, path length and file size. Only verified files SHALL become visible; a failed or cancelled extraction MUST leave no usable result and MUST NOT write outside its staging area.

#### Scenario: Hostile archive

- **WHEN** an archive contains `../` paths, a symbolic link or expands beyond a limit
- **THEN** extraction fails and no file exists outside staging

#### Scenario: Cancelled extraction

- **WHEN** extraction is cancelled midway
- **THEN** no partial component is usable

### Requirement: Licenses travel with components

The author SHALL declare the license and notice files of the component and of every included third-party package or binary. The manifest SHALL record them and the content SHALL include the notice files. A missing license, a component without a notice, or a notice that is not among the files MUST be rejected; Tinfra does not detect licenses itself.

#### Scenario: Missing license

- **WHEN** a declared package has an empty license, or the component lists no notice file
- **THEN** the operation fails with `license-missing` naming the component

### Requirement: First-party components are released independently and immutably

Tinfra's own components SHALL live in the monorepo as `components/<id>`, not as npm packages, each released on its own as an immutable GitHub Release `components-<id>-v<version>` carrying the packed archive and its descriptor. A published release MUST NOT be replaced; a correction is a new version.

#### Scenario: Component-only update

- **WHEN** one component is released
- **THEN** no npm package and no other component has to be released

### Requirement: SDK references are gated on publication

An SDK release MUST NOT reference a component until that component's release is published and its downloaded assets verify against the referenced identity.

#### Scenario: Publication gate

- **WHEN** an SDK release references a component that is unpublished or whose assets do not match
- **THEN** the SDK release is blocked

### Requirement: Components conform in isolation

Every first-party component SHALL pass `runComponentConformance` on its packed archive before release, and external authors SHALL be able to run the same check. It SHALL verify the archive against its descriptor, licenses and notices, and load the entry on each declared runtime from a temporary directory with only its own files, network calls limited to loopback and auto-install disabled. The network limit finds accidents, it is not a sandbox, and `Bun.fetch` is not checked.

#### Scenario: Hidden dependency

- **WHEN** a component works only because the build workspace has a package installed
- **THEN** conformance fails
