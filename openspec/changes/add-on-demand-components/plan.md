# Plan

## Scope and decisions

**Synced on 2026-12-30.** The requirements of phases 1 to 5 are already in `openspec/specs/`, corrected against the code; the text there wins over the deltas of this change. Only the eight requirements about PGlite and Valkey WASM (phases 6 and 7) are pending in `component-resources`. When they are done, sync only those. Also pending: one condition of "Ready only when the own endpoint serves". Tinfra does not check that the `url` belongs to the process it launched, so a `url` of another loopback service can pass. The main spec says so.

**Proposed, not approved.** A user should be able to bind a local service without installing its engine, and an author should be able to ship one without publishing another npm package. Pay for the selected files once per user and content identity. Share verified bytes, never live servers or database state. Keep `tinfra`, `@tinfra/kit`, `@tinfra/cli` and `@tinfra/workspaces` as the four publication units.

Read the deltas together: `component-distribution` defines authoring and transport, `component-cache` owns on-disk semantics, `component-resources` owns execution, `package-distribution` guards installation and release, and `agent-kit` and `local-projects` require programmatic and terminal parity. Preserve `embedded-components`, `go-discovery-wasm`, `environment-lifecycle`, `crash-recovery`, `cli-output`, `database-isolation` and the relational and key-value driver contracts. ADRs 0004 and 0012 govern boundaries and composition. ADRs 0010, 0022 and 0023 describe relevant designs, not permission to change them. Apply TINFRA-SPECIFICATION §§9, 11, 12, 14 and 20–21.

### Ownership and dependency direction

- **Authoring:** a component is data, not a provider. `defineComponent({ id, source, manifest })` is pure. An external author can keep the declaration, build recipe and server entry in a project. No global registration, marketplace, install hook or central account. The proposed `components/<capability>/<implementation>/` source root is for non-workspace builds, not a way around TypeScript ownership. Handwritten production TypeScript stays in registered `src/` modules; build tools stay under `tooling/distribution`. No new package, module or subpath per technology.
- **Provisioning:** propose one registered `infrastructure/components` capability within `packages/tinfra/src`, with declaration, schema, resolver, source and cache responsibilities. `ComponentSource.fetch(artifact, context)` returns a Promise of a byte stream; the resolver, never the source, owns file paths, verification and publication. Use a single HTTP transport for release assets and private HTTPS mirrors. Keep the existing `infrastructure/embedded` reader read-only. Its manifest trusts files inside its package, which is not sufficient for a writable cache. Keep bundled Go and browser provisioning unchanged.
- **Execution:** preserve pure `infrastructure/resources` factories and the public `Resource`, `Provider`, `AcquireContext` and `Lease` contracts in `runtime/resources/model.ts`. A component resource composes a resolver with the owned process lifecycle, not a fake container. Inject acquisition into the provider; runtime must not import concrete sources, engines or adapters. The entry is a declared logical path inside the verified tree, not an arbitrary URL from a server response. The trusted local launcher is separate from that entry. Reuse driver ports where their behavior holds, not merely because the URL looks right.
- **Project and tools:** `project` selects declarations without acquisition. SDK operations return typed data; Kit re-exports or adapts them, and CLI parses, renders and maps exits. Neither library depends on CLI. Where an existing operation needs optional tooling, load its approved implementation only when invoked. No CLI subprocess, terminal scraping, SDK-to-Kit cycle or import of a private workspace path. Review existing command ownership before moving anything.
- **Internals:** schema-first at trust boundaries, readonly types for pure transformations. Use Effect services and layers for I/O, scoped acquisition and interruption, tagged failures and bounded concurrency. Execute only at registered boundaries. Public operations return Promises with options for `signal` and progress. Use existing `report` and CLI logging; do not expose credentials, environment dumps or raw server responses.

### Distribution, identity and trust

1. `components.lock` pins the inputs of a trusted build, not its future output. `components.lock()` is the explicit author operation that updates that file. External npm artifacts use exact original tarballs and pinned SHA-512, not `npm install`. jsDelivr uses explicitly selected raw versioned files, never `+esm`. Authors supply the complete closure, including JS glue, data, extensions and notices; reject gaps rather than solving semver. A local recipe may invoke a pinned compiler explicitly, never dependency lifecycle scripts. Consumer machines need no compiler for downloaded components.
2. `build` emits a versioned runtime manifest and payload. `verify` checks them without executing the payload. `pack` normalizes archive order, timestamps, modes and ownership. Keep the archive digest and URL in an **external** release descriptor to avoid hashing an archive into itself. The lightweight trusted descriptor shipped with an adapter binds the artifact and installed file hashes. Do not fetch the trust root from the same untrusted response. Use a canonical sorted UTF-8 encoding and shared test vectors across runtimes. Reject unsafe paths, symlinks, duplicate names and excessive expansion before publication; bound redirects to authorized origins without forwarding credentials.
3. Example: own a simulator in Rust or a Valkey bridge in the repo, compile to WASM plus a self-contained ESM launcher, test the packed bytes and publish an immutable `components-<id>-v<version>` release after authorization. First-party CI builds changed inputs only, verifies unchanged outputs and reuses released identities. A subsequent SDK release can reference the verified descriptor. Fixes get new versions. Roll back by selecting an earlier reviewed descriptor, not by replacing remote bytes. Third parties may instead use a local directory, private origin or their own release without any Tinfra publication.
4. Store payloads in `<cache>/components/v1/<full-digest>/` with original relative layout. Exclude source URLs from the content key. Keep staging, locks, use records and mutable service state outside the payload. Combine in-flight sharing with a bounded per-key writer lock, a second check under ownership and same-volume atomic publication. Evaluate the installed `@openclaw/fs-safe` lock helpers against kill and stale-owner cases before adoption; rename alone allowed eight simultaneous downloads in the prototype. Never reclaim based solely on a PID or age. Readers hold usage protection through release. For immutable read-only mounts, permit verified reads and disable mutation; never assume missing usage metadata means safe to delete. No automatic eviction, global index dependency or per-file link store.
5. An explicit trusted binding permits a disclosed download of **known pinned files**, not discovery or execution of unknown plugins. Node can walk into a parent's `node_modules`; Bun can auto-install missing imports. Prefer self-contained ESM with explicit relative assets and permitted built-ins. Validate imports and disable ambient resolution, preloads and auto-install in the launcher. Reject unsupported dynamic loading or runtime combinations if closure cannot be enforced. Restrict child environment, loopback endpoints and working directory. Integrity and separate processes are not a sandbox.

### Decisions requiring maintainer review

Before their respective phases, record an ADR covering public names, API reports, new registry edges and execution boundaries, the source root, network consent and allowlists, trusted build and launch policy, archive limits, lifecycle protocol and release permissions. Review CLI parity for legacy commands separately if it would move optional dependencies into the core. Reject unsupported combinations rather than weakening checks. Proposed initial IPC limits: protocol v1, 64 KiB per control message, 64 KiB retained diagnostic tail, handshake bounded by the binding deadline and at most 30 seconds, graceful shutdown within the existing release budget with time reserved for forced termination. Approve the Valkey latency budget and support matrix before using them as release gates. This proposal authorizes no release, policy exception or implementation.

### Verification rule for every phase

Stop for review after each phase. Include user documentation, examples, compatibility notes, changesets for shipped behavior and reviewed API reports in the owning phase. Run focused tests, `bun run check:specs`, `bun run verify:fast` and applicable §21 checks. Run `bun run test:distribution` for public or packaging changes and `bun run test:distribution:go-wasm` when touching shared distribution. Check installed declarations, actual Node and Bun consumers and applicable Linux, macOS and Windows jobs. Record commands, results, unsupported paths and blockers. Use deterministic local origins for routine testing and separate authorized real-origin release checks.

## Phase 1: Programmatic command parity

**Contracts:** Every command behavior is callable through `tinfra` and `@tinfra/kit`; only terminal presentation belongs to `@tinfra/cli`.

**Tests:** Installed SDK and Kit consumers without CLI; compare real outputs, side effects, errors, consent and cancellation with CLI on equivalent isolated projects.

- [x] 1.1 Map `packages/cli/src/commands/main.ts` dispatch and special commands to public operations. Cover create, add, discover-web, generate, test, introspect, compose, doctor and clean, including behavioral flags. Reuse existing operations and close gaps without invoking the launcher.
- [x] 1.2 Document the command-to-operation matrix and enforce parity with consumer and type tests, including noninteractive errors, secret withholding and no implicit execution in `inspect`. Apply the phase verification rule.

## Phase 2: Build and verify a local component without publishing

**Contracts:** `defineComponent`, `ComponentSource`, `components.lock/build/verify/pack` on SDK and Kit; `tinfra component <verb>` for the four author operations.

**Tests:** A clean external consumer and a repo-owned fixture produce identical archives on repeated builds; lock drift, unknown schemas, missing licenses, undeclared imports, path collisions and tampering fail safely.

- [x] 2.1 Agree the manifest, recipe and descriptor schemas and ownership. Implement the local source and deterministic author operations; keep build outputs out of the source tree and npm payload. The author supplies compiled files; a recipe that runs a compiler belongs to 5.1.
- [x] 2.2 Provide reusable source and packed-component conformance checks, independent of static verification. Test blocked network, hostile parent packages and Bun auto-install. Document the external author workflow and apply the phase verification rule.

## Phase 3: Share verified downloads across projects

**Contracts:** `npmRegistry()`, `jsdelivr()`, `httpArtifacts()`, `localFiles()` and custom sources; `cache.pull({ components })`, `list`, `verify`, `remove`, `prune` through both libraries and `tinfra cache <verb>` with explicit declarations. `TINFRA_CACHE_DIR` and `TINFRA_OFFLINE=1` apply to components, not unrelated package-manager or container traffic.

**Tests:** Cold and warm multi-project consumers, eight competing processes, dead writer and abandoned staging, abort one or all waiters, byte corruption, read-only hit, offline miss, archive bombs, link attacks, redirects, stale locks and cleanup during use.

- [x] 3.1 Implement bounded streaming fetch and safe extraction with independent transport and tree checks. Prove matching content reuses a digest across sources, and different variants coexist.
- [x] 3.2 Implement atomic resolution, safe repair, use protection, explicit maintenance and structured progress. Measure warm verification, downloaded bytes and cache contention. Document offline CI preload and apply the phase verification rule.

## Phase 4: Run an external service from the cache

**Contracts:** `defineComponentResource({ name, component, entry, outputs, ...drivers })`, `projectComponents({ bindings })` + `cache.pull({ components })` and corresponding CLI selection. No changes to container defaults.

**Tests:** A third-party service outside the repo using only public exports; preload without startup, mixed container graph, cancellation during each stage, malformed IPC, endpoint ownership, fresh state, synchronous migration, busy child after owner death and no state in cache.

- [x] 4.1 Add inspectable component metadata and dependency selection. Reuse `runtime/providers/processes` and session supervision with bounded versioned messages, protocol probes, scoped cleanup and orphan protection. Do not rely on an idle child's disconnect handler.
- [x] 4.2 Ship provider conformance for local and first-party authors. Verify types for outputs, drivers and unsupported options, document trust and launch limits and apply the phase verification rule.

## Phase 5: Distribute a first-party implementation outside npm

**Contracts:** Independent component versions and immutable reviewed release descriptors; no new npm name. No public publish command or implicit release from `pack`.

**Tests:** Rebuild a representative source artifact with pinned tools, compare bytes, verify notices and simulate interrupted uploads, duplicate tags, changed payloads and an SDK referencing an unpublished artifact.

- [x] 5.1 Register the approved build boundary, let a recipe run a compiler inside it, and integrate component selection and verification with `tooling/distribution`. Keep privileged publication separate from untrusted builds. Exercise a local release fixture without publishing.
- [x] 5.2 Gate SDK packaging on verified immutable references, test rollback and offline reuse, and check the four installed packages for payload growth, import side effects and bundled Go compatibility. Apply the phase verification rule.

## Phase 6: Qualify Valkey as an opt-in store

**Contracts:** `valkeyWasm()` with `redisDriver`, owned fresh instances and existing store outputs. No persistence promise.

**Tests:** Port collision and identity, two instances, 50 clients, TTL, Lua, transactions, blocking calls, pub/sub, cleanup and sequential latency on supported Node and Bun.

- [ ] 6.1 Qualify an upstream version or a separately reviewed repo-built implementation against the same conformance suite. The observed 0.1.1 build did not start on Bun 1.5.0 and took about 100 ms per sequential request. Do not patch private methods or ship a failing adapter.
- [ ] 6.2 Record runtime, hardware, warmup and sample count for the proposed sub-10 ms median gate. Document limitations and apply the phase verification rule before exposing the adapter.

## Phase 7: Qualify PGlite independently of Valkey

**Contracts:** Explicit experimental `pglite()` with a single active client, migrations, verified extensions and `fresh`, not PostgreSQL template isolation. This phase depends on the common provider, not Valkey approval.

**Tests:** Real `pg` clients over the socket, wrong database and credentials, concurrent client refusal, disconnect rollback, supported introspection, migration failures, extension availability, fresh data separation and memory under parallel load.

- [ ] 7.1 Lock PGlite and socket inputs together. Reject unsupported options, `isolate` and `keep` before startup. Confirm migrations release the single connection before handing over the endpoint. Compare supported behavior against container PostgreSQL without claiming equivalence.
- [ ] 7.2 Evaluate independent instance cloning against fresh startup with a migrated schema; record latency, RSS and isolation. Do not expose cloning as template isolation. Document single-session limitations, gate release on conformance and apply the phase verification rule.
