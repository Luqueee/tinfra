# Plan

## Scope and decisions

Make `npm install -D tinfra` (and the equivalent in pnpm and Bun) sufficient for the JavaScript dependencies of built-in adapters. Preserve the four-workspace layout from `consolidate-product-workspaces`. Its install-size decision is superseded for built-in SDKs, not its cold-import requirement. This proposal also supersedes ADR 0014's optional browser peers and ban on implicit browser downloads, specifically for Chromium provisioning on launch. Revise the affected normative guidance in §§4.1, 15.3 and 21.3 when applying. Do not change project-selected Vitest, third-party extensions, the Go analyzer delivery policy or Docker/OS setup. Do not change npm staging, releases or publication.

The current distribution uses optional peers in `packages/tinfra/package.json`; Playwright and Puppeteer currently load lazily but report manual install instructions. Keep lazy SDK evaluation and core SDK variants. Resolve built-in project tooling from Tinfra, not from whichever version happens to be hoisted in the project's application. Keep the existing patched gRPC bundle and do not install a second copy for consumers merely to satisfy private types. Document the deliberate increase in install size and lockfile surface. No new public API or workspace is proposed.

First use of default Chromium may download its pinned vendor revision to a user cache, never during dependency installation. Use an existing explicit override or a verified compatible cache first. Do not assume both SDKs use the same compatible revision. Prefer their existing pinned installer/cache facilities, with one shared internal provisioning workflow for lifecycle where possible. If a separate direct dependency or new registered internal boundary is needed, obtain approval before adding it. Do not add a generic download service, package-manager subprocess for SDK resolution, or OS package installation. Use official versioned downloads and verified integrity information where available. Keep acquisition within the launch scope, use bounded cancellation, and publish cache entries atomically. Live CLI observation discloses the possible download in the existing consent prompt; no extra prompt is needed after authorization.

## Phase 1: Install the built-in SDKs with Tinfra

**Contracts:** same subpaths, SDK ownership in `tinfra`, no new API and no browser postinstall.

**Tests:** install exact packed files with npm/pnpm/Bun from clean directories without SDK declarations, CLI or Kit as prerequisites; resolve the Tinfra-owned SDKs independently of a project's Vite/TypeScript versions; verify the root import graph and Node 24 HTTP demo. Preserve unaffected runner and native analyzer contracts.

- [x] 1.1 Promote used built-in SDKs and tools to direct library dependencies; remove redundant CLI and Kit provisioning; update lockfile, distribution and architecture checks, docs, and affected installation guidance while preserving lazy imports and patched gRPC assets.
- [x] 1.2 Run focused packed installation/cold-import checks, `bun run verify:fast` and `bun run test:distribution`. Record packed size and dependency-count changes; stop for review before adding a downloader.

**Phase 1 results:** `verify:fast` passed (1,065 tests in 202 files). `test:distribution`, the packed missing-browser test and the Node 24 demo passed. Clean npm, pnpm 10.17.1 (the CI pin) and Bun installs resolved all 15 promoted SDKs, even with Vite 7 and TypeScript 5.9 in the consuming project. Root import stayed SDK-free; install and import populated no browser caches.

The exact local `tinfra` tarball went from 446,718 to 446,035 bytes; direct dependencies went from 7 to 22, and the equivalent clean npm library install went from 18 to 286 installed packages on Linux x64. pnpm 11.5.1 with default strict build policy reports `ERR_PNPM_IGNORED_BUILDS` for the transitive `cpu-features`, `protobufjs` and `ssh2` scripts; no approval or override was added. Automatic Chromium provisioning is not implemented in this phase.

## Phase 2: Provision Chromium at first launch

**Contracts:** preserve `WebDriver`, existing overrides and `unknown` native handles. Provision only a compatible Chromium revision; non-Chromium selections stay explicit.

**Tests:** no download or SDK evaluation on import; empty-cache first launch for both engines against a local test page; warm cache and explicit executable without network; cancelled/concurrent/failed download, unsupported platform, invalid override, missing OS libraries, and denied or unavailable CLI consent. Use a controlled fixture for failure cases and smoke the pinned browser revisions on an explicitly reported supported OS and architecture.

- [x] 2.1 Implement bounded, versioned Chromium provisioning behind built-in driver launch, preserving overrides and cache safety. Update actionable diagnostics and existing observation consent disclosures; replace tests for mandatory manual provisioning with the new contract.
- [x] 2.2 Verify focused driver, browser conformance and live CLI tests plus `bun run verify:fast` and exact installed-consumer smoke. Record actual platform coverage and remaining limits. Stop before any release action.

**Phase 2 results:** exact local tarballs installed without a browser download and resolved all 16 Tinfra-owned SDKs with npm, pnpm 10.17.1 and Bun, including consumers with conflicting tooling versions. `bun run test:distribution` passed. On Linux x64 and Node 26.6.0, installed consumers downloaded Playwright Chromium 1208 (Chrome for Testing 145.0.7632.6) and Puppeteer Chrome 158.0.8127.91 into independent empty caches, rendered a loopback page, then rendered it again with the download network unavailable. The 118 focused browser and live CLI tests passed, including denial/no terminal, invalid and explicit binaries, cancellation, concurrent installs and failed extraction cleanup. Installed-consumer checks verified the missing-library diagnostic and the unsupported-platform path using controlled process fixtures.

Playwright 1.58.2's own installer downloaded the pinned Chrome for Testing archive but stalled during extraction under Node 26. Tinfra uses the official Chrome for Testing installer for those Playwright builds, and retains Playwright's installer where it supplies custom Chromium builds. macOS, Windows and custom Chromium download targets were not exercised.

`verify:fast` hit a Dragonfly readiness failure in the parallel run. The unchanged Redis conformance suite passed in isolation (30 tests), and the complete fast gate passed with `bun run verify:checks` and `bun run test:unit --no-file-parallelism` (1,065 tests in 202 files, no exclusions beyond the normal fast gate).
