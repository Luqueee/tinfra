# component-cache Specification

## Purpose

Share verified component files between projects of one user, never running instances, credentials or application state. This cache is separate from the read-only embedded assets of ADR 0022 and the bundled analyzer of ADR 0023.

## Requirements

### Requirement: Resolve by content only on demand

The resolver MUST perform no I/O on import, declaration or planning; only cache operations and the acquisition of a selected binding SHALL provision components. The store SHALL be `components/v1` under `TINFRA_CACHE_DIR`, which must be absolute, otherwise under `tinfra` in an absolute `XDG_CACHE_HOME` or in `~/.cache`. Entries MUST be keyed by the content identity of `component-distribution`, independent of project or id.

#### Scenario: Another project uses a mirror

- **WHEN** another project requests the identical file tree from a different declared source after upgrading Tinfra
- **THEN** the resolver uses the same verified directory without querying either source, including when that directory is read-only

#### Scenario: Conflicting variants coexist

- **WHEN** two manifests of one version select different extensions or incompatible targets
- **THEN** each gets its own entry and neither overwrites the other

#### Scenario: An unused resource is declared

- **WHEN** a test selects only the container binding alongside a component binding
- **THEN** the unselected component causes no lookup, download or startup

### Requirement: Publish only a complete verified tree

Resolution MUST check every file against the caller's trusted manifest, not a local marker, rejecting missing, extra, linked or non-regular files. Writers MUST bound bytes and concurrency, stage privately inside the store and publish verified trees by rename. Repairs MUST recheck under an exclusive lock and never edit an entry in place. The built-in network sources SHALL bound each wait (30 seconds) and each download (15 minutes).

#### Scenario: Corruption with an intact marker

- **WHEN** a data byte and the cached manifest are altered and the component is requested offline
- **THEN** resolution fails before execution with `file-mismatch` naming the component and file; a later online resolution replaces the invalid entry after verification

### Requirement: Offline means no component requests

Offline mode (`TINFRA_OFFLINE=1`, or `offline: true` on `cache.pull`) SHALL forbid component network access: only sources marked `local` are called, and a missing component from any other source fails with `offline-missing`.

#### Scenario: Empty offline cache

- **WHEN** a remote component is absent offline
- **THEN** the resolver makes zero requests, reports the missing identity and how to preload it, and does not change the project's dependencies

#### Scenario: Network fails halfway

- **WHEN** a source times out, exceeds a limit or serves the wrong bytes
- **THEN** no partial result becomes visible, outstanding writers stop before cleanup and the next request can retry

### Requirement: Coordinate concurrent consumers and recover abandoned work

Identical resolutions SHALL share in-flight work in a process and coordinate writers per digest across processes on a local filesystem. Waiting SHALL be cancellable and bounded (15 minutes, then `store-busy`). A departing waiter MUST NOT interrupt remaining consumers. Failed work MUST NOT be retained. Locks SHALL be freed by the operating system when their process dies, so a live writer is never taken over.

#### Scenario: Eight cold consumers

- **WHEN** eight processes request the same missing component and one waiter cancels
- **THEN** the survivors share one successful fetch per required artifact and see only the completed entry; unrelated keys remain independent

#### Scenario: Process dies during publication

- **WHEN** a writer is killed during staging or immediately after publication
- **THEN** a later caller can recover within a bounded wait, reuse any valid result and ignore incomplete staging without manual lock deletion

### Requirement: Maintain files without affecting running services

Listing and verification MUST NOT download, start services or load project configuration. Removal MUST target a unique entry. Pruning MUST require a last-use age threshold and identify abandoned staging. Deletion MUST stay inside the store, skip active or uncertain entries and report removed and skipped entries. Startup MUST NOT evict other versions.

#### Scenario: Cleanup races a running engine

- **WHEN** pruning occurs while a server still needs files for lazy imports or another process is installing a version
- **THEN** neither entry is removed; an eligible unused older version can be reclaimed without touching Chromium, project files or containers

#### Scenario: A version matches several digests

- **WHEN** removal by name and version matches multiple variants
- **THEN** nothing is deleted and the caller receives the matching digest choices
