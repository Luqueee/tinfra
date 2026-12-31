# Contributing to Tinfra

## Local setup

Use Bun 1.5.0, Node.js 26.6.0 with npm and Go 1.27.4 to match the verification job in CI. The published demo also runs on Node.js 24. The checkout needs a Go toolchain because `bun run build` compiles the analyzer with `GOTOOLCHAIN=local`. With an older Go or none, the build warns and omits the analyzer. The Go discovery tests and `bun run test:distribution` then fail.

From the repository root, install the pinned packages, prepare the React Router example and build the documentation site. The generated-file checks use the site's TypeScript configuration and built types.

```sh
bun install --frozen-lockfile
NODE="$(node -p 'process.execPath')"
bun tooling/distribution/src/consumer/prepare-example.ts "$NODE" "$(dirname "$NODE")/../lib/node_modules/npm/bin/npm-cli.js"
(cd website && bun install --frozen-lockfile && bun run build)
```

The example preparation command assumes a Unix-style Node installation with npm under the same prefix. Use the actual Node binary, not a version manager shim. With mise you can also use `mise which node`.

When linked from a checkout, the `tinfra` command uses the CLI built alongside it in `packages/cli/dist`. This keeps the two packages in sync when testing unreleased changes.

## Verification

Run the tests for the affected behavior first, then run the repository checks:

```sh
bun run verify:fast
```

`bun run typecheck` generates the examples' models before type checking them; a bare `bun check` before that reports errors under `examples/` because those generated files do not exist yet.

`verify:fast` runs the repository's build, formatting, architecture, OpenSpec, API, lint, type and test checks. Public API changes require maintainer review; the check fails until approved baselines are updated. See the [foundation decision](docs/decisions/0001-engineering-foundation.md) and [Phase 0 plan](docs/decisions/0002-phase-zero-plan.md) for the accepted foundation and repository protection deviation.

## Documentation

When a change only touches `website/` or `.agents/skills/tinfra-docs/`, run
`bun run verify:docs` instead of `verify:fast`. Run it from the repository root, after `bun install --frozen-lockfile` both there and in `website/`. It checks the
formatting of `website/` and `.agents/skills/tinfra-docs/`, runs advisory style checks
on `website/content/docs/tinfra/**/*.md` and builds the website (TypeScript, static
prerender and site checks, including links and anchors). CI runs the remaining checks on
the pull request.

## Proposing a change

For behavior changes, use the project-local OpenSpec skills: explore the change,
propose its capability deltas and `plan.md`, then apply one verified phase at a
time. Review the result before syncing and archiving; approved ADRs and
engineering policies remain authoritative in their own scope. Changes without
behavioral deltas use `skip_specs: true` in their `.openspec.yaml`. Run
`bun run check:specs` to validate the schema and specifications. Agent skills
are installed in `.agents/skills/`; optional workflows such as verification can
be installed through OpenSpec's profile configuration.

For bug reports, include the smallest reproduction, runtime versions and expected and actual results in a [GitHub issue](https://github.com/tinfra-dev/tinfra/issues). Remove credentials and sensitive application data from logs.

Keep pull requests focused. Describe behavioral and API changes, the checks you ran and any limitations. Write commit messages in English. The suggested format is [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).

For the sandboxed external project runner, see the [external tooling README](tooling/external/README.md).

Pull requests use **squash and merge**. GitHub deletes eligible source branches automatically; delete them manually when it cannot. CI skips dependency installation and code checks only for allowlisted documentation-only changes. In a pull request, changes to texts only (also since the last commit that passed the full checks) run the website build, `verify:checks` and the architecture tests. Package READMEs, policies, code and mixed changes run the full checks, as do the weekly run and any push to `main` beyond that allowlist, unless a pull request already passed them on the same git tree. See [CI scopes](tooling/architecture/README.md).

## Project resources

- [Examples](examples/README.md) — runnable HTTP, browser, process, container and database projects.
- [Behavior specifications](openspec/specs/) — implemented capability requirements and scenarios.
- [Product and engineering baseline](docs/specification/TINFRA-SPECIFICATION.md) — product direction, engineering requirements and future work.
- [Architecture decisions](docs/decisions/) — accepted decisions and implementation boundaries.
- [Contributor instructions](AGENTS.md) — module boundaries, naming and verification.
