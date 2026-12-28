# Distribution tooling

Build and consumer checks for the Phase 0 packages. Run `bun run build` to generate JavaScript and declarations, and `bun run test:distribution` to pack the packages and check an isolated Node and TypeScript consumer. Workspace manifests and the architecture registry must agree on packages, dependencies, and public entries; builds follow dependency order and produce each approved entry. The build turns extensionless TypeScript source imports into Node-compatible ESM and declarations; package exports point to built artifacts rather than private sources. Clean-consumer verification is required before claiming runtime support.

A package may list files and WebAssembly modules to ship in `embedded.json` (`{ "assets": [{ "id", "kind": "text" | "json" | "binary" | "wasm", "path" }] }`). Every build validates the list and syncs `dist/embedded` with it, without re-bundling JavaScript; invalid declarations fail the build. An asset marked `"optional": true` is left out while its file does not exist.

`tinfra` ships the Go analyzer as WebAssembly ([ADR 0023](../../docs/decisions/0023-go-discovery-wasm.md)). `bun run build` compiles it with the local Go toolchain (no toolchain download) into the ignored `packages/tinfra/analyzer/build/`, with that toolchain's `wasm_exec.js` and the licences of Go and every compiled-in module, and skips the compilation while its inputs are unchanged. Without a Go new enough for the analyzer's `go.mod`, the build warns, removes those files and succeeds, but the result cannot be released: `src/consumer/verify-analyzer.sh` rejects a tarball whose analyzer is missing, damaged, built from other sources or unlicensed. `bun run test:distribution:go-wasm` packs `tinfra` and runs discovery from an independent consumer under Node and Bun.

`bun run build` reuses TypeScript's incremental state and re-bundles only packages with changed sources. A change to the set of sources or artifacts, the build configuration, or the toolchain starts a clean build. To force a clean build, run `bun run build:clean`; `test:distribution` always does this before packing.

`bun run check:api` rebuilds declarations before comparing every workspace public entry's declaration report with its versioned baseline. Reports list what each entry exports, plus the package-local declarations those exports refer to (under "Referenced, not exported"); helpers no export reaches are left out. They are not proof of semantic compatibility. Declarations owned by other packages are shown as re-exports, not expanded. Missing, changed, and obsolete reports fail the check. Distribution smoke checks require the installed TypeScript and runtime consumers to cover every public export and entry.

To propose a change, run `bun run propose:api <new-directory>`; it rebuilds declarations first. The command creates a separate directory and never overwrites baselines. Compare the candidate files with the existing `etc/*.api.md` reports, update the baselines deliberately, and request maintainer review. The initial reports were approved by the maintainer.

## Releases

Versions follow SemVer, with the 0.x reading that npm's `^0.x` ranges and Cargo use: before 1.0 a change that can break existing code bumps the **minor** (`0.3.0` → `0.4.0`) and a fix or a compatible addition bumps the **patch** (`0.3.0` → `0.3.1`); from 1.0, the major, minor and patch. A break is anything that can stop a consumer's code or tests from working: a removed or narrowed export, a changed default, error or output. When a public API report (`etc/*.api.md`) loses a declaration line, the **Changeset** check asks for a breaking bump unless the pull request is labelled `compatible-api`; a behaviour change with the same signature (like `keys` failing instead of truncating in 0.3.0) still needs the author's judgement.

Every pull request that changes a package adds a changeset (`bun run changeset`); the **Changeset** check fails without one unless the pull request is labelled `no-changeset` (no user-visible effect). To release, run `bun run version-packages` on a branch: it consumes the changesets, sets the new version, records it in `CHANGELOG.md` and points the website at it. Review and merge that pull request, and approve the publication soon after: until then, the website names a version that npm does not have.

The **Release alpha** workflow builds the committed version (`stable` channel) or a prerelease derived from the pending changesets (`alpha` channel) on a disposable checkout, tests the packed packages, and uploads the exact tarballs with `SHA256SUMS`, `SOURCE_COMMIT`, and the generated changelog. It has no publishing credentials and does not write to npm. `bun run test:distribution <directory>` also retains the tested archives locally. With Bun 1.5.0 and Node 24 on `PATH`, run `bun tooling/distribution/test/consumer/demo-smoke.ts <directory>` against versioned tarballs and their `VERSION` file. The smoke serves those bytes from a loopback registry and checks the README's three launchers and the generated project's test command.

Merging the release pull request starts **Release chain**: a new stable version that npm does not have yet dispatches **Release alpha** on `main` with the `stable` channel. Run it by hand for an `alpha` build. Review the artifact, source commit and changelog.

Publication requires separate authorization. A maintainer must first configure the existing GitHub environment `npm-publish` with at least one required reviewer, and configure npm trusted publishing for each package using `.github/workflows/publish.yml` and that environment. The workflow does not create or protect the environment or configure npm; initial package ownership and trusted-publisher setup require human action. It fails closed if the environment or reviewer is missing. The first publication may require another human-managed bootstrap method if npm does not yet allow trusted publishing for a package.

**Release chain** then waits for that build and, when it succeeds, dispatches **Publish reviewed artifacts** with its run ID, source SHA, version and the `latest` tag; the publication waits for a reviewer of `npm-publish`. Dispatch it by hand from `main` for an alpha (`alpha` tag) or to retry, specifying the same inputs. It verifies the source run, checksums, package manifests and internal version pins, and publishes those exact archives, CLI last, using npm trusted publishing. Prereleases cannot use `latest`. Publishing stops on the first failure; npm versions cannot be republished, so inspect any partial publication and plan recovery manually rather than blindly retrying. After a successful publication its **record** job tags the source commit as `v<version>` and creates the GitHub release with the version's changelog section, the published packages, the artifact digests and `SHA256SUMS`; it skips a version that already has a release.

After a `latest` publication, and once a day, **Context7 refresh** asks Context7 to reindex `/tinfra-dev/tinfra` unless it already did for the version tagged `latest` on npm, which it records as a `context7-<version>` artifact (when that artifact expires, it asks again). Context7 accepts a refresh only every 10 days: a `too-early` answer records nothing, succeeds, and the daily run retries. It needs the repository Actions secret `CONTEXT7_API_KEY` (a key with write access) and fails when it is missing or the request is rejected for any other reason; the npm publication and the **record** job are unaffected.

The `distribution` CI job also lints every packed archive with [publint](https://publint.dev) (package fields and files) and [Are the types wrong?](https://github.com/arethetypeswrong/arethetypeswrong.github.io) with the `esm-only` profile: the packages are ESM-only for Node 24, so CommonJS `require` and the node10 resolution are out of scope.

**Preview packages** publishes the packages of every pull request from this repository, and of every commit on `main` that touches them, to [pkg.pr.new](https://github.com/stackblitz-labs/pkg.pr.new); nothing goes to npm. Install a preview by URL, for example `npm install -D https://pkg.pr.new/tinfra-dev/tinfra/tinfra@<sha> https://pkg.pr.new/@tinfra/cli@<sha>`: use that long form for `tinfra`, which is the one the `@tinfra/cli` preview depends on, or the project gets two copies. pnpm refuses a dependency's own URL dependencies by default (`ERR_PNPM_EXOTIC_SUBDEP`, the `blockExoticSubdeps` setting), so install a preview with `pnpm install --config.block-exotic-subdeps=false` instead of turning the protection off in the project. It needs the pkg.pr.new GitHub App installed on the repository, and skips pull requests from forks.

For local verifier checks, run `bash tooling/distribution/test/consumer/verify-release.sh`. To verify retained archives directly, run `bash tooling/distribution/src/consumer/verify-release.sh <artifact-directory> <version> <source-sha> <dist-tag> <order-output-file>`. Neither command publishes.

## Component releases

First-party components are released on their own, outside npm ([ADR 0028](../../docs/decisions/0028-component-releases.md)). Each lives in `components/<id>/` with a `components.ts` (or `components.mjs`) that declares exactly that component, its `components.lock` and, when something must be compiled, a `recipe.json`:

```json
{
  "toolchain": [{ "run": ["go", "version"], "prints": "go1.27.4" }],
  "env": { "GOOS": "js", "GOARCH": "wasm", "CGO_ENABLED": "0" },
  "steps": [["go", "build", "-trimpath", "-o", "build/engine.wasm", "."]],
  "output": "build"
}
```

Every `toolchain` command must print `prints` as a whole word. The steps run without a shell, with only `PATH`, `HOME`, `TMPDIR` and `env`, twice, in two copies of the component without `output`; both runs must produce the same files. No dependency lifecycle script runs. Without a `recipe.json` the files are used as they are.

`bun tooling/distribution/src/components/cli.ts build components/<id> <empty-directory>` (after `bun run build`) compiles, builds, verifies, packs and runs the component conformance checks, and writes `<id>-<version>.tgz` and `<id>-<version>.json`. For a new or changed component, run it once, then `tinfra component lock components.ts` in the component's directory, and commit the lock: a build fails while the output differs from it.

The **Component release** workflow builds the changed components of a pull request and never publishes them. To release one, run it by hand from `main` with the component's id. Its `publish` job waits for a reviewer of the `component-release` environment and creates the release `components-<id>-v<version>` without making it "latest". Before the first release, a maintainer must create that environment with a required reviewer and enable immutable releases in the repository. Running it again for the same bytes does nothing, an interrupted upload is started again, and a published version is never replaced: release a new version.

To have the SDK reference a release, commit its `<id>-<version>.json` to `packages/tinfra/components/`. Packing the SDK for release then downloads and verifies every referenced component, and fails for one that is not published or does not match.

`bun run test:distribution:components` rehearses a release with the Go analyzer as the component, against a host in the same process; it publishes nothing. It needs Go 1.27.4 and a finished `bun run build`.
