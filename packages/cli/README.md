# @tinfra/cli

The command implementation used on demand by the `tinfra` package. Install `tinfra`
to get the public command, or run it with `npx`, `pnpm dlx` or `bunx`. The same
package manager fetches the matching CLI and installs the demo dependencies.
Use `npx tinfra create demo` to try it, or install `tinfra`
in a project and use `npx tinfra add .`. See the [root README](../../README.md)
for installation, package-manager alternatives and `package.json` scripts.

- `tinfra create demo` creates a new `tinfra-demo` project and runs its example.

- `tinfra add <path> [--yes] [--run=local|container]` reads one project (it never runs its code), says what it recognizes and why, and declares it in `tinfra.config.ts` after you confirm. A Dockerfile wins over the language's start script; the other way is shown and `--run` picks it. Where the port is not evidence (several settings, or a script that fixes it) it is listed, not guessed, and the binding is only started. An existing configuration is extended, never replaced; a name already bound gets a suffix. `--yes` writes only what it is sure of.
- `tinfra component <lock|build|verify|pack> <file> [--output <dir>]` runs that step on the components `<file>` exports by default. It executes the file. See [External components](../kit/README.md#external-components).
- `tinfra cache pull [--only=<binding>,...] [--offline]` preloads the components that the bindings of `tinfra.config.ts` run, with those of their dependencies, and starts nothing. See [Component services](../kit/README.md#component-services).
- `tinfra cache pull <file> [--offline]`, `cache list`, `cache verify`, `cache remove <digest|id@version>` and `cache prune --older-than <days>` fill and maintain the cache of components shared by your projects. See [The shared cache](../kit/README.md#the-shared-cache).
- `tinfra discover-web` prints static route evidence and limitations as JSON for review; it does not change the contract or start the application.
- `tinfra generate [name] [--type web] [--output <path>] [--check]` plans configured source and local resource/importer generators (including Compose); when exactly one supported web route adapter is detected, it also generates its static evidence model. `--check` stays local and offline.
- `tinfra test [--runner=vitest|node:test] [--only=<binding>,...] [--generate] [--type web] [--output <path>] [--logs <dir> [--keep-logs <n>] [--redact <NAME>,...]] [file...]` checks local generated artifacts before acquiring resources; `--generate` runs the project plan first. `--logs <dir>` keeps the log of every service in `<dir>/<run id>/<service>.log` and what the test runner printed (stdout and stderr, without colors) in `<dir>/<run id>/test.log` when the run ends, passed or failed, and the newest `--keep-logs` runs (default 10) remain. The console output does not change. `--redact <NAME>,...` names environment variables whose values are replaced by `<NAME>` in every file written (values shorter than 8 characters are not redacted, with a warning; only the literal value is found, not an encoded form); without it logs are copied as printed and may contain secrets.
- `tinfra doctor [--only=<binding>,...]` checks, without starting anything, that the executables declared with `requires` on a service (`service({ requires: [{ bin: 'mp3val', hint: 'node scripts/build.ts mp3val' }] })`) are in the `PATH` the service gets: its literal `env.PATH`, else this process's (a `PATH` computed from other resources is not known beforehand, so the process one is used). It prints `✗ <binding> needs \`<bin>\` in PATH → <hint>`for each missing one and exits 1, or exits 0.`tinfra test`runs the same check first and fails with code`missing_binary`before starting any resource. On Windows`PATHEXT` is honoured.
- `tinfra introspect <name> [--check]` writes the typed schema of a database binding; introspection is explicit and is not part of project generation or offline checks.
- `tinfra compose <name> <file>... [--output <path>] [--check]` writes the typed outline of Compose services without starting them. `--output` selects its output root; without it the historical `.tinfra` root is used. This standalone command does not load `tinfra.config.ts`.
- `tinfra clean` removes the containers that runs which ended without cleaning up (a `kill -9`, a lost CI runner) left behind, and says how many. It also removes the temporary directories of component services of such runs. A session does the same when it starts; the Docker engines also remove their containers within seconds of a kill through a reaper.

For project generation (`tinfra generate` and `tinfra test --generate`), the output root can be set with `Object.assign(project, { output: 'generated' })`; `--output <path>` overrides it for generation, checks and clients running under `tinfra test`. Direct sessions use the project setting. Without either setting, existing generator paths remain unchanged.

`tinfra add` previews what it will write in the directory where you run it. If neither `.env` nor `.env.example` exists there, `add` creates `.env.example` with blank entries for detected required variables not supplied by Tinfra. If the template already exists, `add` offers to append only missing names; `--yes` leaves an existing template alone. Tinfra does not load the template or write to `.env`.

On an interactive color terminal, move through the choices with `↑` and `↓`, press Enter to select, or Ctrl+C to cancel. A plain terminal or `NO_COLOR` uses typed answers instead.

It reports with levels, as plain text without a terminal or with `NO_COLOR`; an error prints its message and one `caused by:` line per cause, and `tinfra --verbose <command>` adds the stack frames of Tinfra's errors, and the lines an image build prints (`tinfra test` shows its steps — “Building api…”, “Built api in 1.8 s” — without them). `vitest` is an optional peer dependency, needed only for `tinfra test` with the default runner.

Every command is also a function of `tinfra/project` and `@tinfra/kit`, which `@tinfra/cli` only adapts to the terminal; see [Commands from code](https://github.com/tinfra-dev/tinfra/blob/main/packages/kit/README.md#commands-from-code).

### A reviewed web model

Declare a JSON input in a source-backed binding, for example:

```ts
tinfra.bind('site', external({ url: 'http://localhost:3000' }), {
  source: { kind: 'web', path: 'web-contract.json' },
});
```

`web-contract.json` is explicit project data, not a crawl:

```json
{
  "version": 1,
  "protocol": "web",
  "pages": [
    {
      "id": "home",
      "path": "/",
      "provenance": { "kind": "declared", "source": "web-contract.json" },
      "elements": [
        {
          "id": "login",
          "provenance": { "kind": "declared", "source": "web-contract.json" },
          "locator": { "by": "role", "role": "button", "name": "Log in" }
        }
      ]
    }
  ]
}
```

`tinfra generate site` writes `.tinfra/site/web.ts` and its ownership manifest. Import `web.home.elements.login` to use the typed locator with `tinfra`; removing it from the input removes it from the type. `tinfra generate site --check` reports drift without writing or starting the application. Unknown facts can use `opaque` instead of `locator`; they and static or observed facts are retained as evidence, not made into declared expectations. The manifest refuses replacement of handwritten or edited files.

To review static route findings, run `tinfra discover-web` from the application
directory. Copy selected `routeEvidence` entries into the JSON contract; they
remain evidence, not declarations. To compare one with a declared page route,
add a `routeAssociations` entry containing the page's `pageId` and the
evidence's `subject` and provenance `source`. Set the page's `route` explicitly,
for example `{ "pattern": "/users/:id", "parameters": ["id"] }`.
Generation exposes conflicts and unmatched or ambiguous evidence in
`routeDiagnostics`; it never updates declared routes from discovery.

The static subset covers Next.js App Router and React Router v7 Framework route
files/configuration. Unsupported or dynamically computed routing, rewrites and
custom roots are reported as incomplete rather than inferred. A declared route
does not prove runtime reachability or authentication state; browser observation
does not include requests made on the server while rendering SSR pages.

With one supported Next.js App Router or React Router v7 Framework target and
no configured web source, `tinfra generate` writes the route evidence model to
`.tinfra/web-discovery/` by default (the configured or CLI output root takes precedence).
It does not promote discovered routes to declared pages or start the app. `--type web` selects
web discovery but not among multiple targets; ambiguous detection fails and asks for an explicit
web contract.

### Consent-based runtime observation

A web source may omit `path` when its binding is a direct Tinfra `service` with an
explicit `command`, `cwd`, fixed `listen.port`, HTTP readiness check, and explicit
`driver: 'playwright'` or `driver: 'puppeteer'`.
Declare it as `source: { kind: 'web', driver: 'playwright' }` (or use
`driver: 'puppeteer'`). Tinfra exposes only execution metadata through
`webBinding`; it does not expose environment values or evaluate resource
factories to discover it.
The CLI starts only that
selected service after interactive consent, then uses a dedicated browser with
a deadline. The consent notice shows the command, working directory, port,
target, deadline, effects, and that accessibility-tree evidence is filtered in
memory and not persisted. Declining or running non-interactively fails closed.

`tinfra test --generate` requests this observation before running tests.
Ordinary `tinfra test` can reuse saved observation artifacts without regenerating
or observing again when their manifest, file and contract hashes are consistent
and verifiable static route evidence still matches. It warns that application
or service changes and the live state have not been verified. Missing, edited,
inconsistent or locally stale artifacts fail before test resources start.
The existing manifest does not fingerprint all application or configuration
inputs; this check cannot establish that the saved observation is current.

`tinfra generate --check` stays offline: static evidence can be checked, while
live-only evidence is reported as unknown rather than stale. No
`web-contract.json` is needed for this path; the explicit JSON contract above
remains the reviewed-input option.
