# Specification Delta

## Purpose

Define how a component is declared, built, locked, verified, packed and published as reproducible JavaScript, WebAssembly and data files, independently of npm packages and of any language. All requirements are proposed and unimplemented.

## ADDED Requirements

### Requirement: A component declaration is pure

_Status: proposed. Policy: TINFRA-SPECIFICATION §11; ADR 0022 (user components need their own change)._

`defineComponent({ id, source, manifest })` SHALL only describe a component. Importing or evaluating a declaration MUST NOT read files, open connections, start processes, compile WebAssembly or write anything. External authors SHALL be able to declare and use their own components through public exports, without publishing to Tinfra or any registry.

#### Scenario: Importing a declaration

- **WHEN** a module that declares components is imported offline with an empty cache
- **THEN** the import succeeds without file, network or process activity

#### Scenario: A component written outside Tinfra

- **WHEN** an external project declares a component over its own files
- **THEN** it locks, builds, verifies and packs it locally without any publication or Tinfra release

### Requirement: Sources deliver bytes of exact artifacts

_Status: proposed. Policy: TINFRA-SPECIFICATION §11._

A source SHALL implement `ComponentSource.fetch(artifact, context): Promise<ReadableStream<Uint8Array>>` and MUST name exact content, never a range, tag or "latest". Built-in sources SHALL be npm (original registry tarball, SHA-512 checked), jsDelivr (exact raw files, never `+esm` or other transforms), local files and HTTP. Private and custom sources SHALL use the same contract.

#### Scenario: npm tarball integrity

- **WHEN** the downloaded tarball does not match the pinned SHA-512
- **THEN** the operation fails before any entry is extracted

#### Scenario: Transformed CDN content

- **WHEN** an artifact names a jsDelivr `+esm` or other on-the-fly transformed URL
- **THEN** it is rejected

### Requirement: A source is transport and grants no trust

_Status: proposed. Policy: TINFRA-SPECIFICATION §11._

Bytes from any source MUST pass the same integrity, limit and extraction checks. Fetching SHALL happen only during an explicit operation, honor cancellation and keep TLS verification. Credentials MUST be redacted from errors, locks and manifests.

#### Scenario: Private source

- **WHEN** a custom source streams an artifact from a private store
- **THEN** the result passes the same checks and has the same identity as the same content from a public source

### Requirement: The build generates a versioned manifest

_Status: proposed. Policy: TINFRA-SPECIFICATION §21.3; ADR 0022._

The build SHALL generate manifest version 1 recording the runtime packages with exact versions, every file's logical path, size and SHA-256, the target when the content depends on one, and licenses. An unknown manifest version MUST be rejected.

#### Scenario: Unknown version

- **WHEN** a manifest declares an unsupported version
- **THEN** it is rejected

### Requirement: The manifest defines content identity

_Status: proposed. Policy: TINFRA-SPECIFICATION §21.3._

Content identity SHALL be the full SHA-256 of a canonical encoding of the sorted runtime package versions, logical paths, file sizes and hashes, and target when applicable. It MUST NOT depend on transport, source location, archive encoding, timestamps or the Tinfra version.

#### Scenario: Same content, different transport

- **WHEN** identical content is obtained from a registry, a local directory and a packed release, or with another Tinfra version
- **THEN** the content identity is the same

#### Scenario: Content changes

- **WHEN** any file byte, logical path, runtime package version or target changes
- **THEN** the content identity changes

### Requirement: Components are locked to a complete runtime closure

_Status: proposed. Policy: TINFRA-SPECIFICATION §11._

`lock` SHALL record in `components.lock` exact input artifacts, integrity and the complete runtime package closure. For a first-party source build, the recipe committed beside the sources SHALL pin the exact toolchain, and compiling them MUST reproduce the locked bytes. Build, verify and pack MUST use only locked inputs and only `lock` may change the file. The runtime manifest pins the output identity.

#### Scenario: Lock drift

- **WHEN** the declaration no longer matches `components.lock`
- **THEN** build fails naming the component and leaves the lock unchanged

#### Scenario: Compiled output drift

- **WHEN** compiling a first-party component's committed sources with its pinned toolchain does not produce the locked bytes
- **THEN** the release is not prepared and the lock is unchanged

### Requirement: Components are self-contained

_Status: proposed. Policy: TINFRA-SPECIFICATION §11 and §12.3._

No operation SHALL run package installation or lifecycle scripts. Running a component MUST NOT discover or install dependencies, import a package from the project, a parent directory or a global location, or rely on Bun auto-install.

#### Scenario: Missing dependency

- **WHEN** a component's code imports a package that is not in its locked content, even one installed in the consuming project
- **THEN** the import is not satisfied from the environment and verification or loading fails naming it

#### Scenario: Install script

- **WHEN** a locked npm package declares an install script
- **THEN** the script is not run

### Requirement: Authoring operations are local

_Status: proposed. Policy: TINFRA-SPECIFICATION §21.3._

`lock`, `build`, `verify` and `pack` SHALL be available to every author through both the SDK and the CLI with the same results, without publication. Failures MUST name the component and MUST NOT leave partial output presented as complete.

#### Scenario: Local failure

- **WHEN** a build fails midway
- **THEN** the error names the component and no output is presented as complete

### Requirement: Build, verify and pack are reproducible

_Status: proposed. Policy: TINFRA-SPECIFICATION §21.3; ADR 0022._

Unchanged locked inputs MUST produce identical files, manifest and identity. Verify SHALL check the manifest, the lock and every file's size and SHA-256 without executing component code. Pack SHALL produce one deterministic archive carrying the manifest, files and license notices.

#### Scenario: Rebuild

- **WHEN** the same locked inputs are built and packed twice in different directories
- **THEN** the manifests and archives are byte-identical

#### Scenario: Tampered file

- **WHEN** a built file differs from the manifest
- **THEN** verify fails naming the component and the file

### Requirement: Archive extraction is safe and bounded

_Status: proposed. Policy: TINFRA-SPECIFICATION §11._

Extraction MUST reject absolute or escaping paths, links, device and other special entries, duplicate or platform-colliding paths, and content exceeding limits on compressed size, expanded size, entry count, path length and single-file size. Only verified files SHALL become visible; a failed or cancelled extraction MUST leave no usable result and MUST NOT modify anything outside its staging area.

#### Scenario: Hostile archive

- **WHEN** an archive contains `../` paths, a symbolic link or expands beyond a limit
- **THEN** extraction fails and no file exists outside staging

#### Scenario: Cancelled extraction

- **WHEN** extraction is cancelled midway
- **THEN** no partial component is usable

### Requirement: Licenses travel with components

_Status: proposed. Policy: TINFRA-SPECIFICATION §21.3 (license confirmed before release); ADR 0022 (third-party binaries need notices)._

The manifest SHALL record the license of every included third-party package or binary, and the content SHALL include the required license and notice files. Build MUST fail for included content with no determinable license unless the author declares it explicitly.

#### Scenario: Missing license

- **WHEN** a locked package provides no license information and the author declares none
- **THEN** build fails naming the package

### Requirement: First-party components are released independently and immutably

_Status: proposed. Policy: TINFRA-SPECIFICATION §21.3._

Tinfra's own components SHALL live in the monorepo as non-npm, language-independent units, each released on its own as an immutable GitHub Release carrying the packed archive, manifest and license notices. A published release MUST NOT be replaced; a correction is a new release.

#### Scenario: Component-only update

- **WHEN** one component is released
- **THEN** no npm package and no other component has to be released

### Requirement: SDK references are gated on publication

_Status: proposed. Policy: TINFRA-SPECIFICATION §21.3._

An SDK release MUST NOT reference a component until that component's release is published and its downloaded assets verify against the referenced identity.

#### Scenario: Publication gate

- **WHEN** an SDK release references a component that is unpublished or whose assets do not match
- **THEN** the SDK release is blocked

### Requirement: Components conform in isolation

_Status: proposed. Policy: TINFRA-SPECIFICATION §21.3 (clean consumer verification of packed output)._

Every first-party component SHALL pass a conformance check on the packed archive, and external authors SHALL be able to run the same check locally. It SHALL verify integrity, reproducibility and licenses, and load the component on each declared runtime and target from an unrelated directory with no `node_modules`, no network and auto-install unavailable.

#### Scenario: Hidden dependency

- **WHEN** a component works only because the build workspace has a package installed
- **THEN** conformance fails
