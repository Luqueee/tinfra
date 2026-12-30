# Plan

## Scope and decisions

Integrate the existing `@tinfra/contracts` implementation into `tinfra` without publishing a separate contracts package. The maintainer explicitly approved the `tinfra/contracts` public subpath and requires user-importable types to come from Tinfra. Preserve existing behavior and root exports; migrate all consumers and declarations with no compatibility alias. To retain the six-directory architecture limit, the maintainer approved grouping clients and contracts under the `protocols` module, while retaining the existing public client subpaths. Move ownership and dependencies into the library registry without relaxing module or purity rules. Maintain lightweight root imports and a single interoperable runtime graph. Preserve the existing `@tinfra/workspaces` package, added to main after the preceding alpha candidate; update release tooling for four workspaces and two existing native analyzer packages. Do not publish, dispatch release, mutate npm staging, or change the release draft.

## Phase 1: Integrate contracts into Tinfra

**Contracts:** Existing contract API moves to `tinfra/contracts`; `@tinfra/contracts` is removed. HTTP, RPC, web and generated-client consumers remain compatible within the new library.

**Tests:** Run existing contract, type, caller and distribution consumers. Validate exact packed artifacts and TypeScript declarations without a contracts package; confirm cold imports and the six-package release set. Run `bun run verify:fast` and applicable release checks.

- [x] 1.1 Move contract code, tests and type tests into the Tinfra workspace, migrate imports and API reports, and adapt registered boundaries without loosening policies.
- [x] 1.2 Update workspace metadata, bundled consumers, release tooling, relevant user-facing documentation and lockfile; preserve platform analyzer packages.
- [x] 1.3 Run focused tests, the project fast gate and exact packed-consumer verification. Record the results and any platform limitations. Stop for review without publishing.

**Results:** `bun run verify:checks` and `bun run test:unit --no-file-parallelism` passed (1,084 tests in 206 files). The parallel `verify:fast` run passed 1,074 tests but Dragonfly did not become ready, leaving its 10 tests skipped; the same suite passed in the serial run. `bun run test:distribution` passed with four workspace tarballs and two analyzer tarballs; none contains an `@tinfra/contracts` metadata, JavaScript or declaration reference. The installed consumer checks runtime and TypeScript imports from `tinfra/contracts`, existing capability imports and absence of the old package.

After deleting old ignored package build directories, the full integration step passed (140 tests in 26 files), browser and CLI tests passed (121 tests in 12 files), and the packed npm, pnpm 10.17.1 and Bun matrix resolved the built-in SDKs including when the project selected conflicting tooling. Linux x64 and its preinstalled browser were exercised; macOS and Windows were not retested for this change.
