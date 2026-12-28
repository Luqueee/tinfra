# Tinfra — Contributor Instructions

The canonical specifications for implemented behavior are in `openspec/specs/`. Read the relevant capability specs and the applicable requirements in `docs/specification/TINFRA-SPECIFICATION.md` before modifying the repository. Requirements omitted from a capability spec retain their original scope, phase and approval status. Resolve apparent conflicts with approved policy and accepted ADRs rather than silently weakening them.

## Architecture

- Use Bun workspaces, TypeScript, Effect 4, Oxlint and Oxfmt according to the pinned repository configuration. Effect-first, not Effect-only.
- Keep features cohesive. Every type has an owner, every module a boundary, and every package an explicit public API.
- Follow the deny-by-default package and module dependency graph. Do not make the compiler/runtime depend on concrete adapters or each other.
- Compiler orchestration depends on importer and generator contracts, not concrete plugins; JSON Schema processors do not depend on HTTP contracts, and artifact management consumes plans rather than source formats or protocols. Effect execution is restricted to registered boundaries.
- Within a feature import implementation files directly; between features import authorized module entries; across packages import public package names/subpaths. Do not import your own barrel.
- Use extensionless relative TypeScript imports and re-exports, including directory entries without `/index`; preserve extensions for non-TypeScript assets. Build and verify Node-compatible ESM artifacts separately.
- Use explicit named exports and type-only imports/exports. Barrels contain re-exports only; no wildcard flattening, executable code or unapproved public entry points.
- Schema-first at trust boundaries, type-first for pure computation. Preserve inference, readonly semantics, semantic IDs, wire/runtime distinctions and typed errors. No unsafe type escapes.

## Effect

Effect is how Tinfra is written inside, not what users see. Use it by default wherever code does one of these: acquires and releases something (containers, processes, connections, temporary files), performs I/O, runs concurrently, must be cancellable, or retries or times out. Write it with `Effect.gen`, `Effect.acquireRelease` / `Scope` for anything that must be released, typed errors (`Data.TaggedError`) instead of thrown strings, and `Layer` for services a module needs.

- Do not hand-roll lifecycle with `try`/`finally`, `await using`, manual `AbortSignal` plumbing or `Promise.all` cleanup arrays in new code. If you are about to write one, write it with Effect. A deliberate exception is named in the pull request with the reason.
- Pure computation stays plain functions: no Effect where nothing is acquired, awaited or failed.
- The public API stays Promise-based and plain TypeScript; no Effect type appears in an exported signature (`public-effect`). Run an Effect only at its boundary, in a module registered `effectExecution`, with `Effect.runPromise(effect, { signal })` so cancellation reaches it. Extension authors may be offered Effect explicitly, never required.
- A resource, runner or driver that needs lifecycle exposes it as an Effect internally and as a Promise at the edge: one implementation, two faces, never two implementations.

## Structure and naming

Use English, kebab-case paths, camelCase functions/values, PascalCase types/schemas/services, `FeatureService`, `FeatureLive`, `FeatureTest`, and domain-specific file names. Follow the detailed naming table in §14.

Name files by their responsibility without repeating their parent directory name: for example, `discovery/adapter.ts` and `session/launch.ts`, not `discovery/discovery-adapter.ts` or `session/session-launch.ts`. Equivalent adapters use the same role names and structure, such as `playwright/driver.ts`, `playwright/event.ts`, `playwright/page.ts` and the same filenames under `puppeteer/`. Shared code belongs outside the adapter directories.

Handwritten production limits: 8 direct files, 6 child directories, 10 combined entries, depth 4 under src, 250 nonblank lines/file, 50/function, complexity 10, nesting 3, 4 parameters. Follow separate test and generated policies. Never split code artificially to pass a limit. Use approved scaffolding for new boundaries; do not create empty packages or catch-all utilities.

All production TypeScript belongs in authorized `src/` directories, including tooling. Unit tests belong in dedicated `test/` directories, type tests in `typetest/`, and cross-package tests in the appropriate root `tests/` category. Never colocate tests or fixtures with production code.

Every workspace package and internal tool has a registered profile. Its `src/` root contains only the explicit package barrel `index.ts` and registered first-level functional modules. Each module has an explicit `index.ts`, owns its types and errors, and may depend only on modules listed in the registry. A re-export-only facade needs no artificial module. Mirror module paths under `test/` and `typetest/` where applicable; keep fixtures out of `src/`.

Use reserved filenames (`model.ts`, `schema.ts`, `service.ts`, `layer.ts`, `errors.ts`, `codec.ts`, `constants.ts`, `define.ts`, `create.ts`, `config.ts`) only for their module-owned responsibility. Descriptive names are welcome; catch-all directories and numbered partitions are not. Scaffolding proposes, but never registers or approves, a new module or package.

## Generalize, do not specialize

A technology (test runner, database, container engine, protocol, importer) is a **value that implements a port**, never a new package, entry point or module named after it.

- Group by capability, not by vendor: `tinfra/resources` holds every containerized resource; a test runner is an implementation of the runner port, not a subpath that the core knows about. Do not create `@tinfra/<technology>`, `tinfra/<technology>` or `<technology>-*` modules.
- Before adding anything named after a technology, state in the PR the port it implements and which second technology would use that port unchanged. If adding the next one needs a change in the core or in the port, the port is wrong: fix the port first.
- Adapters are thin mappings onto the port. Shared logic (scopes, lifecycle, collision checks, error messages) lives behind the port once, never copied per adapter.
- The core and `tinfra` never import a technology. It is passed in as a value (`t.test(runner)`, `use(plugin)`), so a third party can add one from outside this repository with no change here.
- Every port ships a conformance suite. An adapter is accepted when it passes it, which is also how the second implementation proves the port.
- Public names describe the capability (`runner`, `containers`, `introspect`), not a vendor. A vendor name may appear only as the adapter's own export (`vitest`, `postgres`).
- Agents must not register a new package, entry point or module for a technology; propose it to the maintainer with the port and the second user.

## Workflow

Behavior changes follow OpenSpec, using the project-local skills in `.agents/skills/` (start from `openspec`):

1. **Explore** (optional) the problem with `openspec-explore`; read the relevant behavior specs, engineering policy, owning README, applicable ADRs and local instructions first.
2. **Propose** with `openspec-propose`: one delta spec per affected capability under `openspec/changes/<name>/specs/` and a `plan.md` split into verified phases. Resolve decisions that need maintainer approval before implementing; a proposal approves no new API, package or module boundary, or policy exception.
3. **Apply** one phase at a time with `openspec-apply-change`: smallest cohesive change in the permitted module, with the behavior/type/conformance tests it needs and updated docs and approved API reports. Stop after each phase.
4. **Verify**: run focused checks, `bun run verify:fast` and the other applicable checks from §21; report what changed, actual commands and results, untested paths and blockers. When a change only touches `website/` or `.agents/skills/tinfra-docs/`, run `bun run verify:docs` (seconds) instead of `verify:fast`; CI runs the remaining checks on the pull request.
5. **Sync and archive** (`openspec-sync-specs`, `openspec-archive-change`) only after review, so `openspec/specs/` keeps describing implemented behavior.
6. Merge pull requests with squash and merge. Delete the source branch after merging; GitHub does this automatically for eligible branches in this repository.

A change with no observable behavior (refactor, tooling, CI, docs, tests) needs no delta: record `skip_specs: true` in the change's `.openspec.yaml` instead of inventing one. Always run `bun run check:specs` (part of `verify:fast`) when specs or changes are touched. Do not commit or publish as part of the workflow without authorization.

## Hard boundaries

Never relax lint, TypeScript, architecture, CI or release policies to make a task pass. Do not approve your own exceptions, new workspace boundaries or public API changes. Do not hand-edit generated files, bypass tests, fabricate results, accept broken snapshots or publish without authorization. Treat arbitrary project configuration/plugins as trusted executable code; do not expose secrets or mutate external infrastructure without explicit permissions.

Start with Phase 0 in §23. Establish a reproducible repository, verified enforcement and a minimal manually typed HTTP client before expanding scope. Any departure from the proposed baseline requires evidence and maintainer review.
