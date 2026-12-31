# Proposed 1.0 delta: component public names ([D01](../../plan.md))

## MODIFIED Requirements

### Requirement: Sources deliver bytes of exact artifacts

A source SHALL implement `ComponentSource.fetch(artifact, context): Promise<ReadableStream<Uint8Array>>` for an exact artifact. The built-in sources SHALL be members of `componentSources` from `tinfra/adapters`: npm registry (tarball checked against a pinned SHA-512), jsDelivr (published files of an exact version), local files and HTTP artifacts; npm and jsDelivr MUST reject ranges and tags. Custom sources SHALL use the same contract.

#### Scenario: npm tarball integrity

- **WHEN** the downloaded tarball does not match the pinned SHA-512
- **THEN** the operation fails before any entry is extracted

#### Scenario: Transformed CDN content

- **WHEN** an artifact names a jsDelivr path that is generated on request, such as `+esm`, `.min.js` or `.min.css`
- **THEN** it is rejected

### Requirement: Components conform in isolation

Every first-party component SHALL pass `conformance.component` from `tinfra/adapters` on its packed archive before release, and external authors SHALL be able to run the same check. It SHALL verify the archive against its descriptor, licenses and notices, and load the entry on each declared runtime from a temporary directory with only its own files, network calls limited to loopback and auto-install disabled. The network limit finds accidents, it is not a sandbox, and `Bun.fetch` is not checked.

#### Scenario: Hidden dependency

- **WHEN** a component works only because the build workspace has a package installed
- **THEN** conformance fails

### Requirement: Components are locked to a complete runtime closure

`lock` SHALL record in `components.lock` a digest of each declaration, which covers its declared runtime packages, and the name, size and SHA-256 of every input. Build, verify and pack MUST use only locked inputs, and only `lock` SHALL change the file. A first-party component built from sources SHALL have a `recipe.json` that pins its toolchain and compiles them twice to the same bytes.

#### Scenario: Lock drift

- **WHEN** the declaration no longer matches `components.lock`
- **THEN** build fails with `lock_drift` naming the component and leaves the lock unchanged

#### Scenario: Compiled output drift

- **WHEN** compiling a first-party component's committed sources with its pinned toolchain gives different bytes between two builds, or bytes other than the locked ones
- **THEN** the release is not prepared and the lock is unchanged
