# Tinfra

Tinfra is a TypeScript integration testing toolkit for real services, isolated databases and HTTP failures. Start a Go backend from a TypeScript test, give each test a fresh PostgreSQL database or check that retrying an order does not create a second invoice. Keep your runner: Vitest, `node:test` or `bun:test`.

[Documentation](https://luqueee.dev/docs/tinfra/) · [Runnable examples](examples/README.md) · [API](packages/tinfra/README.md) · [CLI](https://luqueee.dev/docs/tinfra/reference/cli/) · [Agent guide](https://luqueee.dev/docs/tinfra/ai-agents/) · [Markdown index](https://luqueee.dev/docs/tinfra/llms.txt)

> **Experimental.** Check [npm](https://www.npmjs.com/package/tinfra) for the latest release. This branch can include unreleased changes. APIs and platform support may change before 1.0.

## Try the demo

With Node.js 24 and your chosen package manager, run one of these:

```sh
npx tinfra create demo
# or
pnpm dlx tinfra create demo
# or
bunx tinfra create demo
```

Tinfra creates `./tinfra-demo`, installs its dependencies and runs an HTTP test with `node:test`. It does not overwrite an existing directory. Docker and a separate CLI installation are not required.

Run the test again with the same package manager:

```sh
cd tinfra-demo
npm test              # npx / npm
# pnpm test           # pnpm dlx
# bun run test        # bunx
```

To try the current source instead of the published release, clone this repository and run:

```sh
bun install --frozen-lockfile
bun run example:node-test
# or: bun run example:http
```

See the [examples catalog](examples/README.md) for the other runnable projects and their requirements.

## Add Tinfra to a project

Install Tinfra as a development dependency:

```sh
npm install --save-dev tinfra
# or: pnpm add --save-dev tinfra
# or: bun add --dev tinfra
```

`tinfra` provides the public command. It fetches the matching `@tinfra/cli` on demand using the package manager that launched it. The first download needs registry access. For Vitest, install the matching CLI locally too (see below). Linked from a checkout of this repository, it runs the CLI built beside it (`packages/cli/dist`) instead, so unreleased changes of both packages run together.

From the directory where you want the configuration, inspect an existing project:

```sh
npx tinfra add .
```

`add` previews its findings and asks before writing `tinfra.config.ts`. It does not run the inspected project's code. Review the generated configuration and write tests for your project; discovery does not create those tests.

Add scripts to your existing `package.json`:

```json
{
  "scripts": {
    "test:integration": "tinfra test --runner=node:test",
    "tinfra:generate": "tinfra generate",
    "tinfra:check": "tinfra generate --check"
  }
}
```

Then run `npm run test:integration`, `npm run tinfra:generate` or `npm run tinfra:check` (or the equivalent `pnpm` / `bun run` commands). `generate --check` checks configured generated artifacts without writing them or starting services. Use `tinfra test --generate` to generate before running tests.

Vitest is the default for `tinfra test`. For a new Vitest project, run `npm install --save-dev tinfra @tinfra/cli vitest@5` and use `"test:integration": "tinfra test"`. In an existing project match the CLI version to `tinfra`: a [cached CLI may not resolve Vitest](https://luqueee.dev/docs/tinfra/guides/troubleshooting/#cannot-find-package-vitest). `node:test` needs no Vitest installation. See the [runner adapters](https://luqueee.dev/docs/tinfra/guides/runners/) and [CLI guide](packages/cli/README.md).

### Declare a service and test it

In a Node.js 24 project, save this as `server.js` (or use your own service that listens on `PORT` and returns 200 at `/`):

```js
import { createServer } from 'node:http';

createServer((_, response) => response.end('Hello, Tinfra!')).listen(
  Number(process.env.PORT),
  '127.0.0.1',
);
```

Declare the process in `tinfra.config.ts`:

```ts
import { service, tinfra } from 'tinfra';

export default tinfra.bind(
  'api',
  service({
    command: ['node', 'server.js'],
    env: { PORT: '{port}' },
    ready: { type: 'tcp' },
  }),
);
```

Tinfra chooses a port, starts the service and releases it after the test session. In this checkout, `tinfra test` infers the bindings from the callback by default. Save the test as `api.test.ts`:

```ts
import assert from 'node:assert/strict';
import { nodeTest } from 'tinfra/node-test';
import t from './tinfra.config.ts';

const test = t.test(nodeTest);

test('the API responds', async ({ api }) => {
  const response = await fetch(api.url);
  assert.equal(response.status, 200);
});
```

Declare `const test = t.test(nodeTest)` in each test file, not in an imported helper. The runner reads inline callbacks before it starts resources. For dynamic registrations or shared wrappers that already select their bindings explicitly, set `.testing({ inferNeeds: false })` to keep the previous behavior.

Run `npm run test:integration`. This example expects the service to return HTTP 200 at `/`; it does not generate a contract. For a typed HTTP client, see the [manual contract example](examples/http/README.md).

### Start PostgreSQL and Redis for a test

For a project that needs both services, use this `tinfra.config.ts` with Docker running:

```ts
import { docker, postgres, redis, tinfra } from 'tinfra';

export default tinfra.use(docker()).bind('db', postgres()).bind('cache', redis());
```

A callback that destructures `{ db, cache }` gets `db.url` and `cache.url`. Tinfra starts the containers and removes them after the session. If a service already exists, bind `external({ url })` instead: you supply its address and Tinfra does not start or stop it.

You only need [`.pipe()`](https://luqueee.dev/docs/tinfra/guides/projects/) if you want to reuse a configuration helper: `project.pipe(withCache)` means `withCache(project)`.

### Fail the run when a simulator was not used

When a project replaces a dependency with a simulator and redirects a service to it, a redirect that silently stops working lets the run pass against the real dependency or against nothing. Declare with `expect` that the binding must have been used:

```ts
import { service, tinfra } from 'tinfra';

export default tinfra.bind(
  'discord',
  service({ command: ['node', 'simulator.js'], ready: { type: 'http', path: '/health' } }),
  {
    expect: {
      // The simulator counts what it receives; any resource can be asked in its own way.
      used: async ({ url }) => (await (await fetch(`${url}/requests`)).json()).length > 0,
      reason: 'the Core never reached the simulator',
    },
  },
);
```

`used` receives the outputs of the resource and returns whether it was used. Tinfra calls it once, after the tests and before releasing the resource, and only if that binding was started in the run. If it returns `false` or throws, `tinfra test` exits with a non-zero code and prints `Binding "discord" was expected to be used during the session, but it was not: the Core never reached the simulator`; a thrown error is shown as its cause. When a test already failed, only that failure is reported and the check is skipped. Outputs are never printed. `expect` cannot be combined with `isolate`, `fresh` or a dependency on one of them. With `start()` or `session()` the check runs when the scope closes; `session.close({ failed: true })` skips it. A check that has not settled within `expect.timeoutMs` (a positive integer in milliseconds, 30 000 by default) counts as not verified, so a hung probe cannot block the release.

## What you can use

- **Projects and resources:** declare local processes, containers, Compose services, databases and caches; Tinfra manages their configured lifecycles.
- **Clients and contracts:** send raw HTTP requests, define contracts manually, or generate supported contracts and typed clients from sources. Unary and streaming gRPC clients and browser clients are also available.
- **Tests:** destructure the resources you use, run with Vitest, `node:test` or `bun:test`, and use the same project operations programmatically.
- **Isolation:** [run PostgreSQL tests in parallel](https://luqueee.dev/docs/tinfra/recipes/parallel-postgres-vitest/) with separate databases. The container examples require Docker.
- **Resilience:** [test lost HTTP responses](https://luqueee.dev/docs/tinfra/guides/network-failures/) with the preview `network()` and `net.survives()` APIs. The separate [Go checkout example](examples/go-checkout/) uses its own proxy and checks persisted orders and invoices in PostgreSQL.
- **Web discovery:** inspect supported routes statically or opt in to consent-based browser observation. Observation is not a substitute for reviewing the resulting evidence.

For an existing service, use the HTTP client without configuring a project. Replace the illustrative URL with your own:

```typescript
import { http } from 'tinfra';

const client = http.client({ baseUrl: 'https://api.example.test' });
const response = await client.get('/health');

console.log(response.status);
```

Built-in browser, database and container adapter SDKs come with Tinfra. Docker, browser binaries and operating-system libraries are not installed with the package. Chromium can be downloaded on first use; see the [Tinfra guide](packages/tinfra/README.md) for prerequisites and supported options.

## Explore

- [Examples](examples/README.md) — runnable HTTP, browser, process, container and database projects.
- [Behavior specifications](openspec/specs/) — implemented capability requirements and scenarios.
- [Product and engineering baseline](docs/specification/TINFRA-SPECIFICATION.md) — product direction, engineering requirements and future work.
- [Architecture decisions](docs/decisions/) — accepted decisions and implementation boundaries.
- [Contributor instructions](AGENTS.md) — module boundaries, naming and verification.

## Contributing

Use Bun **1.5.0** and install the pinned dependencies:

```sh
bun install --frozen-lockfile
bun run verify:fast
```

Before the first `verify:fast` on a machine, prepare what CI prepares in its own steps; without them the checks fail for reasons unrelated to your change:

- **Go 1.27.4**, as in CI. `bun run build` compiles the Go analyzer with `GOTOOLCHAIN=local`; with an older Go or none it warns and builds `tinfra` without it, and the Go discovery tests and `bun run test:distribution` then fail.
- **The React Router example's `node_modules`**: `bun tooling/distribution/src/consumer/prepare-example.ts "$NODE" "$(dirname "$NODE")/../lib/node_modules/npm/bin/npm-cli.js"`, where `NODE` is the absolute path of the real `node` binary. With a version manager, `command -v node` returns its shim; use the manager's own lookup, such as `mise which node`.
- **The documentation site**: `cd website && bun install --frozen-lockfile && bun run build`. The lint of generated files reads its TypeScript configuration and built types.

`bun run typecheck` generates the examples' models before type checking them; a bare `bun check` before that reports errors under `examples/` because those generated files do not exist yet.

`verify:fast` runs the repository's build, formatting, architecture, OpenSpec, API, lint, type and test checks. Public API changes require maintainer review; the check fails until approved baselines are updated. See the [foundation decision](docs/decisions/0001-engineering-foundation.md) and [Phase 0 plan](docs/decisions/0002-phase-zero-plan.md) for the accepted foundation and repository protection deviation.

While iterating on documentation only, run `bun run verify:docs` from the repository
root, after `bun install --frozen-lockfile` both there and in `website/`. It checks the
formatting of `website/` and `.agents/skills/tinfra-docs/`, runs advisory style checks
on `website/content/docs/tinfra/**/*.md` and builds the website (TypeScript, static
prerender and site checks, including links and anchors). It does not replace
`verify:fast` or CI for final change verification.

For behavior changes, use the project-local OpenSpec skills: explore the change,
propose its capability deltas and `plan.md`, then apply one verified phase at a
time. Review the result before syncing and archiving; approved ADRs and
engineering policies remain authoritative in their own scope. Changes without
behavioral deltas use `skip_specs: true` in their change metadata. Run
`bun run check:specs` to validate the schema and specifications. Agent skills
are installed in `.agents/skills/`; optional workflows such as verification can
be installed through OpenSpec's profile configuration.

For the sandboxed external project runner, see the [external tooling README](tooling/external/README.md).

Pull requests use **squash and merge**. GitHub deletes eligible source branches automatically; delete them manually when it cannot. CI skips dependency installation and code checks only for allowlisted documentation-only changes. Package READMEs, policies, specifications, code and mixed changes run the full checks, as does the weekly run.
