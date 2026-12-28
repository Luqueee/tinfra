# 0028 — Component releases

Status: proposed.

## Context

ADR 0025 and 0026 pack, share and pin a component, but Tinfra has no way to release its own outside npm. Some need a compiler to build. Whatever runs a compiler must not be able to publish, and a released version must never change.

## Decision

- **Sources live in the monorepo** under `components/<id>/`. Each component is versioned and released alone, as a GitHub release tagged `components-<id>-v<version>` holding the packed archive and its descriptor.
- **A recipe is data**, `recipe.json`: the toolchain to check, an environment, commands without a shell and an output directory. The tooling names no technology.
- **Every build runs twice**, from copies of different path length with empty `HOME` and `TMPDIR`, and must produce the same bytes. `components.lock` pins them.
- **Two jobs.** The build job can only read. The publishing job waits for a reviewer, runs no recipe or component code and installs nothing.
- **Published once.** The release is a draft until both files were downloaded back and compared, and it must end up immutable. The same bytes again change nothing; other bytes need a new version.
- **The SDK references a release by its descriptor**, `packages/tinfra/components/<id>-<version>.json`, and is not packed for release until every reference downloads and verifies.

## Alternatives rejected

- **An npm package per component.** Versions would be tied to npm publication and installation would download components nobody uses.
- **Committing built files.** A reviewer cannot read them, and the repository grows with every version.
- **Building in the publishing job.** A compiler or a build dependency would run next to the write token.
- **Sandboxing recipes in containers.** Recipes are reviewed code on an isolated runner; the hermetic environment is there for reproducibility, not as a sandbox.

## Consequences

The repository must have immutable releases and a reviewer-protected `component-release` environment before the first release. A build that is not reproducible cannot be released. Downloads come from the repository named in the `tinfra` package, so moving the repository needs a new SDK release.
