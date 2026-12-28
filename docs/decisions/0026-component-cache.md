# 0026 — Component cache and remote sources

Status: accepted.

## Context

ADR 0025 packs a component from local files. Using one from a registry or a server must not download it at package installation, once per project, or trust bytes nobody pinned. Several processes, in one or many containers, may ask for the same component at once and any of them may be killed.

## Decision

- **Entries are named by content identity** under `components/v1` in the user's cache directory. Every hit rehashes the files against the caller's trusted manifest, never against a marker in the cache.
- **Locks are `node:sqlite` transactions** on one empty file per digest: exclusive to write or remove, shared while reading. The operating system frees them when a process dies, so recovery needs no age, heartbeat or PID. Lock files are never deleted. The cache therefore needs a local filesystem.
- **Publication** stages beside the entries, verifies the whole tree and renames it. An invalid entry is renamed away, never edited.
- **Three sources** implement the existing `ComponentSource` port: `httpArtifacts`, `jsdelivr` and `npmRegistry`. They share one transport: https (http to loopback only), bounded redirects to declared origins, headers for the first origin only, stall and overall timeouts, and errors without headers, URLs or bodies.
- **npm integrity is pinned in the declaration.** `npmRegistry` requires the SHA-512 of each exact version, checks it before decompressing and makes no metadata request. jsDelivr serves only published files of exact versions; its generated output is refused.
- **Offline** (`TINFRA_OFFLINE=1`) calls only sources marked `local`.
- **New public names:** `cache`, the three sources, `ComponentDescriptor` and their types, re-exported by `@tinfra/kit`; `tinfra cache` only calls them.

## Alternatives rejected

- **The lock helpers of `@openclaw/fs-safe`.** They expire a lock by age, so a slow download or a paused machine loses it while still writing.
- **PID files.** A PID is meaningless or reused across containers that share a cache.
- **Integrity from registry metadata.** Whoever serves the tarball serves the metadata too, and it would add a request.
- **Installing with a package manager.** It runs scripts, resolves dependencies and writes into the project.

## Consequences

The cache layout is a versioned contract. Every hit costs a full rehash. One npm tarball is held in memory while its operation runs, within 128 MiB downloaded and 512 MiB expanded. Nothing is evicted automatically. Integrity is not a sandbox, and nothing here executes a component.
