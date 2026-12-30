# The launcher runs the CLI of its own checkout

`main` keeps the version of the last release until the next one (`version-packages` sets it for stable; alpha derives a prerelease from the pending changesets). A project that links `tinfra` from a checkout therefore launched `@tinfra/cli@<that version>` from the registry, which predates the unreleased runtime it was paired with: a failing run reported `Execution and cleanup failed` because that CLI did not pass `failed` to `close()` (#202, #205).

- [x] When `packages/cli/dist/commands/bin.js` exists beside the package and its manifest is `@tinfra/cli`, the launcher runs it with the same Node and environment instead of resolving the published CLI.
- [x] An installed `tinfra` has no such sibling (`node_modules/cli` is another package and is ignored by name), so it keeps resolving the published CLI as before.
- [x] Unit tests for the detection (built sibling, unbuilt sibling, unrelated sibling, this checkout); README.

## Open questions

- Bumping `main`'s version right after each release was considered and dropped: the stable workflow releases the committed version, which must be a plain `x.y.z`, and the version is managed by Changesets; running the sibling CLI removes the skew without changing how versions move.
