# Plan

## Scope and evidence

Proposed pre-alpha cutover from 16 product workspaces to **four real workspaces**: `tinfra`, `@tinfra/contracts`, `@tinfra/cli`, `@tinfra/kit`. Remove the merged workspace manifests, package names, source references and duplicate entry points; do not make them private workspace aliases. Keep the existing private tooling, examples and fixtures outside the product count. Review baseline: `2dfbeee2acb1dcb6603a9c0cc0a82066ffcabd39`.

`packages/cli/src/commands/{generate,test}.ts` and `packages/cli/src/project/` currently implement project operations; `packages/cli/src/add/{add,binding}.ts` imports Kit for inspection, planning and writing. Kit's current evidence reader, validation and writer in `packages/kit/src/{inspect,check,render}/` supply reusable operations; `probe` already composes a runtime session. Tinfra already owns its `host`, session and introspection behavior. This is a move of ownership, not a second API that wraps the CLI or a removal of working capabilities.

This proposal supersedes only the affected boundaries of TINFRA-SPECIFICATION §§4.1, 12, 15 and the package placement portions of ADRs 0004, 0005 and 0008–0014. It does not relax module direction, contracts, consent, ownership, Effect, licensing, or structural limits in §§14–17 and §21. The merged `alpha-readiness` change is complete but not archived at the review baseline; review and reconcile its canonical deltas before syncing this change. Preserve cancellation/cleanup ordering and handwritten contract protection even where the base canonical text is older than that change.

## Final workspace and module layout

| Real workspace                             | Module ownership and public contract                                                                                                                                                                                                                                                                               |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/tinfra` (`tinfra`)               | Composition, execution, resources and clients; static analysis, artifact planning/building and reusable project operations. Keep the existing root and runner entries; propose `tinfra/project` plus capability entries shown below. The package-manager launcher remains an executable, not a library import.     |
| `packages/contracts` (`@tinfra/contracts`) | Portable HTTP, RPC and web contracts, schema validation and algebra, source option shapes. Retain the package root; no parsers, drivers, project files or lifecycle. Store source-shaped data under the existing assembly boundary, not a seventh root module. Preserve `TinfraSources` augmentation via `tinfra`. |
| `packages/cli` (`@tinfra/cli`)             | Command dispatch, argument and environment decoding, confirmation UI, terminal reports and process signals/exit status. No public project operations remain here; provide the existing CLI executable, not an alias for moved TypeScript APIs.                                                                     |
| `packages/kit` (`@tinfra/kit`)             | Programmatic agent/script workflows and their structured evidence, manifests and consent model. Keep the existing root API (`inspect`, manifest builder, render/write, probe, workspace helpers); route the shared primitives to `tinfra/project`. No terminal subprocess or parsing stdout.                       |

Proposed `packages/tinfra/src/` shape: six first-level functional modules plus `index.ts`. Nested entry files map directly through the approved manifest/registry entries; do not add root shims or expose internal barrels. The groups below describe ownership, not permission to move folders unchanged past the depth or entry caps.

| Module            | Consolidates                                                                                                                                                                                                                                                                                                                                              | Public entries to review                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `runtime/`        | `@tinfra/runtime` lifecycle and provider ports; existing bindings, sessions, scopes and runner adapters. Keep the runtime independent of parsers, generators, SDKs and concrete engines.                                                                                                                                                                  | Root `tinfra`, `tinfra/node-test`, `tinfra/vitest`                      |
| `clients/`        | `@tinfra/http`, `@tinfra/clients` and `@tinfra/web`: wire/client ports, HTTP, unary gRPC and browser drivers/models. Browser drivers remain values implementing the existing port.                                                                                                                                                                        | `tinfra/http`, `tinfra/rpc`, `tinfra/web`                               |
| `infrastructure/` | `@tinfra/containers`, `@tinfra/databases` and Compose execution. Split engine implementations, resource definitions and database drivers into `engines/`, `resources/` and `drivers/`. Runtime acquires supplied values and does not discover vendors.                                                                                                    | `tinfra/resources`                                                      |
| `sources/`        | The three discovery workspaces, protocol importers from `@tinfra/compiler`, and static Compose analysis. Own parser adapters and source reads, not runtime lifetimes or artifact writes. The Go analyzer source moves to `packages/tinfra/analyzer/`, outside the TypeScript source tree.                                                                 | `tinfra/sources` for the reviewed standalone importer/extension surface |
| `artifacts/`      | `@tinfra/codegen` and the generation side of `@tinfra/compiler`: model-to-artifact generation, ownership manifests, check/write and fresh publication. Consume portable contracts and plans, not concrete parsers, engines or project configs.                                                                                                            | `tinfra/artifacts` for standalone generation, plan and writer APIs      |
| `project/`        | Reusable loading, bounded inspection/setup and shared configuration writer, discover/observe, generation orchestration, execution/cancellation and introspection. Compose lower modules through their authorized entries. Own the package-manager launcher here as an isolated executable that neither imports operations nor appears in library entries. | `tinfra/project`; `tinfra` executable retains the existing command      |

```text
src/infrastructure/
├── index.ts                     # Public entry: tinfra/resources
├── engines/
│   ├── docker/
│   │   ├── cli/
│   │   ├── api/
│   │   └── reaper/
│   ├── testcontainers/
│   ├── build/                   # Shared by the engines that build images
│   └── compose/                 # Executes stacks, not individual containers
├── resources/
│   ├── define.ts
│   ├── relational/              # postgres(), mysql()
│   └── key-value/               # redis(), valkey(), dragonfly()
└── drivers/
    ├── postgres/
    ├── mysql/
    └── redis/                   # RESP driver for Redis, Valkey and Dragonfly
```

Engines create and remove infrastructure; resource definitions specify what to run and when it is ready; drivers handle connections, queries and database introspection. Resource definitions may compose a driver value without choosing an engine. Engines do not import database drivers. Compose stack execution belongs in `engines/compose`; it does not implement the container engine port. Static Compose analysis stays in `sources/` and generation in `artifacts/`.

The Tinfra product package edges are `@tinfra/cli → tinfra`, `@tinfra/kit → tinfra`, and `tinfra → @tinfra/contracts`. Kit declarations reference the Tinfra public entries, not private contract or runtime files. There is no reverse edge or `@tinfra/cli → @tinfra/kit`. `project` is the composition layer. Lower features consume contracts or registered ports, never `project`; sources and artifact management do not depend on runtime or one another. Only project orchestration coordinates observation and may compose compiler and runtime behavior. The `tinfra` shim resolves the CLI through the initiating package manager as it does now; this is not a manifest dependency and is not the programmatic API.

### Project module layout

```text
src/project/
├── index.ts             # Public entry: tinfra/project
├── config/
│   ├── load.ts          # Explicit load of trusted tinfra.config.ts
│   ├── select.ts        # Selected project or binding
│   └── outputs.ts       # Effective output root and destinations
├── setup/
│   ├── inspect.ts       # Bounded static project evidence
│   ├── plan.ts          # Proposed changes from explicit choices
│   └── write.ts         # Apply a validated plan without overwriting concurrent changes
├── generation/
│   ├── plan.ts          # Assign generators, order dependencies and detect collisions
│   ├── generate.ts      # Execute the plan and return generated files
│   └── check.ts         # Check the same plan without writing
├── observation/
│   ├── plan.ts          # Command, port, driver, bounds and risks
│   └── observe.ts       # Coordinate the service and browser after consent
├── test-run/
│   ├── select.ts        # Test files, filters and explicit bindings
│   ├── infer-needs.ts   # Resource needs of selected tests
│   └── run.ts           # Check or generate, select resources and run tests
├── clean.ts             # Select cleanup scope and delegate to runtime
├── introspect.ts        # Select the resource and destination for its schema
└── launcher/           # Isolated executable; not part of tinfra/project
```

This layout fixes responsibilities, not exact files or signatures. Static setup inspection does not load executable configuration. `config/load.ts` explicitly loads trusted configuration. `setup/plan.ts` and `observation/plan.ts` propose actions but do not perform them. `test-run/run.ts` coordinates the operation; `runtime` owns resource lifecycle and runner shutdown. Keep capability-specific options rather than a single `ProjectContext` or `CommandOptions`. `index.ts` exposes reviewed operations, not internal plans and helpers by default.

## Shared operations and decisions

- **Setup:** move the existing bounded fact reader, source selection/plan and deterministic validated writer below both callers. `tinfra add` supplies terminal choice, confirmation and presentation. Kit keeps agent-oriented evidence and manifest/probe workflows, building on structured operations rather than duplicating ownership or starting a CLI subprocess. Inspection never executes project code, chooses a launch command or returns environment values. Live probing and observation require the existing explicit authorization and bounds.
- **Generate and check:** reuse `generateProjects` and `checkProjects` results (`project`, `files` or `stale`/`unknown`) and the current unified generation plan. Move operational APIs now exported by CLI to the appropriate `tinfra/project` entry and remove CLI re-exports. Keep the shared output root, offline drift check, no source start in static mode, and preflight/ownership protections. Standalone importers and generators remain usable without CLI or Kit.
- **Run and clean:** expose the existing operations (`testProjects`, `cleanProjects` and introspection) through the project entry, keeping `host` and lifecycle in `runtime`. Operations return structured results/failures/events and accept cancellation; CLI alone prints status and sets exit codes. Preserve runner output and the existing rules for cancelled tests, `--only`, inferred needs, kept resources and aggregated teardown failures. Do not normalize runner-specific output into a new cross-runner report format.
- **Imports:** cut over generated standalone HTTP to `tinfra/http` and unary gRPC to `tinfra/rpc`; generated web declarations augment `tinfra/web`. The existing generated contract root import and runner augmentation points stay as they are. Port current public use cases, not every internal path: enumerate exports and runtime/declaration consumers before removing any reviewed API. Migrate Kit-rendered resource/browser imports, generated Compose output, examples, snapshots, config templates and tests in the same cutover. Regenerate artifacts, never edit generated files by hand.

## Installation and build decisions

- **Bare library stays lightweight.** Keep the root ESM graph limited to current lightweight configuration and runtime primitives; no parser, CLI, Kit, browser engine or SDK on that path. Declare heavy optional tooling and providers as optional peers on the package that uses them and load by capability; the CLI may provision pinned tools needed by its current commands without implementing those tools. Kit supplies only what its existing flows need. There is a concrete compatibility risk: CLI uses Vite 8 while the repository/example toolchain uses Vite 7 and has a version-specific patch. Validate isolated resolution with npm, pnpm and Bun; workspace hoisting or a dynamic import alone is not evidence that a bare install is lightweight or the on-demand CLI can find its chosen peers. Missing optional features must name the dependency rather than silently degrade.
- **One emitted module graph per capability.** Public subpaths use authorized entry files and must not create incompatible duplicate classes/services or split runtime state between entries. Preserve the special `@grpc/grpc-js` patched build, proto assets and notices on the proposed RPC entry; externalizing the patched import could silently ship unpatched code. Do not deduplicate the different grpc-js version pulled by dockerode by fiat. Keep generated Protobuf runtime requirements explicit and test real proxy/TLS consumers in packed Node/Bun installations.
- **Four real workspaces, six tarballs.** Keep the two existing Go platform packages generated from release tooling (Linux x64 and Darwin arm64) with exact versions and notices. The CLI declares them as platform-filtered optional dependencies; Tinfra's discovery entry consumes them as optional peers or accepts the existing explicit executable. Verify resolution in a strict pnpm install and in a programmatic consumer with no CLI. Bare Tinfra does not download the helper by default. Existing first-alpha artifacts and staging do not match this layout. A successor candidate must be built and verified after merge; do not approve, discard or replace staging, change the draft, create a tag or publish during this change.
  +- **CLI is executable-only.** Distribution currently expects at least one package export (`tooling/distribution/src/workspaces/workspaces.ts`). Register and validate a CLI with a real bin and no library export, rather than retaining a fake API or allowing arbitrary empty workspaces. Cover the executable with the packed launcher tests.
- **Approval boundary.** Approve the exact public entries/API reports and registry graph before applying. Reuse existing profiles where possible and register explicit internal edges and Effect execution boundaries; no wildcard exemptions, policy relaxation or extra package under a private name. Bring any actual policy/API conflict back for decision rather than hiding it in a shim. The draft keeps terminal compatibility, documented application behavior and trust boundaries; the old import names change before the first public alpha.

## Phase 1: Put shared project behavior under Tinfra

**Contracts:** approve `tinfra/project` and the ownership of the moved API; retain current package names and non-project operations until the cutover. **Tests:** parity of CLI and programmatic operations, offline drift, static/read-only inspect, setup ownership, consent, both runners and teardown.

- [x] 1.1 Inventory approved exports and consumers, settle the proposed public capability subpaths and record dependency/profile approvals.
- [x] 1.2 Move setup/inspection and shared writer primitives, then move command orchestration to Tinfra. Rewire CLI and Kit without routing through one another; keep existing legacy workspace dependencies temporary and explicitly registered without reverse edges.
- [x] 1.3 Run focused project/CLI/Kit regressions and `bun run verify:fast` with applicable fixture preparation; stop for review before the package cutover.

## Phase 2: Consolidate product workspaces and verify the release-shaped build

**Contracts:** exactly four workspace manifests; approved destination subpaths and updated API reports; no deleted package names in delivered imports. **Tests:** clean standalone consumers, native analyzer, real browser/DB/Compose and gRPC paths.

- [x] 2.1 Move implementations into the six feature boundaries, remove the twelve merged workspace identities and migrate every import, fixture, generated specifier and augmentation. Update package scripts, TS project references, registry, build state, architecture tests, API reports, lockfile, examples, docs and affected approved policies as one coherent cutover; keep the no-cycle rule and structural checks.
- [x] 2.2 Move Go builder/resolver paths and version pins; update Changesets and the release workflow's exact package-set, license and hash gates. Preserve the patched gRPC bundle and resource/capability cold imports. Do not dispatch a publishing workflow or touch npm staging.
- [x] 2.3 Run `bun run verify:fast`, the CLI/browser/conformance and live integration suites applicable to the moves, and `bun run test:distribution` with six exact versioned tarballs. In clean npm/pnpm/Bun consumers verify the Node 24 demo, bare-library and Kit-without-CLI imports, API/declaration resolution, module identity, generated HTTP/RPC/web/Compose consumers and optional dependency errors. Smoke the exact Linux x64 and Apple Silicon Go analyzers. Record actual results and unsupported paths; stop before any release action.

### Phase 2 verification

- Frozen Bun lockfile and `bun run verify:fast`: 1,065 tests in 202 files, with architecture, lint, formatting, generated types, API reports and specs passing.
- `bun run test:distribution`: four JavaScript and two Go tarballs at the workspace version `0.0.0`. Verified package names and exact dependency pins, licenses, SHA-256 digests, patched gRPC assets, and generated HTTP/RPC/web/Compose consumers.
- Clean npm, pnpm and Bun consumers: Node 24 demo and standalone HTTP/RPC, bare import, Kit without CLI, shared `KitError` identity, and standalone Linux Go helper resolution. Missing YAML and browser peers report errors only when the corresponding capability is used. Proxy/TLS smoke exercised the packed JavaScript with Node and Bun.
- Live CLI and browser suites: 112 tests in 10 files. `bun run test:external -- externalGrpcHealth` passed on local Docker. The exact Linux x64 and Darwin arm64 analyzer binaries both discovered `GET /albums` with HTTP `200`; this does not verify the whole library on macOS or Windows.
- No release workflow, tag, upload, npm staging change or publication. A successor alpha candidate still needs to be built from the merged SHA.
