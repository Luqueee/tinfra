# Specification Delta

## Purpose

Share verified component files between projects of one user, never running instances, credentials or application state. All requirements below are proposed. This cache is separate from the read-only embedded assets of ADR 0022 and the bundled analyzer of ADR 0023. Tinfra specification §§9, 11 and 21 and the existing trust policy still apply.

## ADDED Requirements

### Requirement: Resolve by content only on demand

The resolver MUST perform no I/O on import, declaration or planning. Only explicit cache operations or selected binding acquisition may provision components. The private store SHALL use `components/v1` under an absolute `TINFRA_CACHE_DIR`, otherwise under `tinfra` in the absolute `XDG_CACHE_HOME` or `~/.cache`. Keys MUST use the full content identity defined by `component-distribution`, independent of project or display name.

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

Resolution MUST check every file against the caller's trusted manifest, not a local marker, rejecting missing, extra, linked, non-regular or escaping files. Writers MUST bound bytes, concurrency and time, stage privately on the same filesystem and publish verified trees atomically. Repairs MUST recheck under exclusive ownership and never edit a live entry in place.

#### Scenario: Corruption with an intact marker

- **WHEN** a data byte and the cached manifest are altered and the component is requested offline
- **THEN** resolution fails before execution with an integrity error identifying the component and file; a later online resolution can replace the invalid entry after verification

### Requirement: Offline means no component requests

Offline mode (`TINFRA_OFFLINE=1` or an explicit offline request) MUST forbid component network access, including metadata and fallback requests.

#### Scenario: Empty offline cache

- **WHEN** a remote component is absent offline
- **THEN** the resolver makes zero requests, reports the missing identity and how to preload it, and does not change the project's dependencies

#### Scenario: Network fails halfway

- **WHEN** a source times out, exceeds a limit or serves the wrong bytes
- **THEN** no partial result becomes visible, outstanding writers stop before cleanup and the next request can retry

### Requirement: Coordinate concurrent consumers and recover abandoned work

Identical resolutions SHALL share in-flight work in a process and coordinate writers per digest across processes on a local filesystem. Waiting SHALL be bounded and cancellable. A departing waiter MUST NOT interrupt remaining consumers. Failed work MUST NOT be retained. Recovery MUST distinguish abandoned ownership from a live writer and fence a former owner from replacing the winner.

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
