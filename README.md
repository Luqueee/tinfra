# Tinfra

Tinfra is a TypeScript-first toolkit for testing services and infrastructure written in any language. Declare the resources your tests need, run them with Vitest, `node:test` or `bun test`, and use typed clients for supported HTTP, gRPC and web workflows.

> **Status: experimental.** `0.1.0` is published on npm. APIs and platform support may change before 1.0.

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

`tinfra` provides the public command. It fetches the matching `@tinfra/cli` on demand using the package manager that launched it; you do not need to install or invoke `@tinfra/cli` yourself. The first download needs registry access. Linked from a checkout of this repository, it runs the CLI built beside it (`packages/cli/dist`) instead, so unreleased changes of both packages run together.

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

To use Vitest instead, install a compatible Vitest 5 release in your project and use `"test:integration": "tinfra test"`; the default runner is Vitest. `node:test` needs no Vitest installation. See the [CLI guide](packages/cli/README.md) for command options and the [Tinfra guide](packages/tinfra/README.md) for configuration and test APIs.

### Declare a service and test it

For a project with an existing `server.js` that listens on `process.env.PORT`, a minimal `tinfra.config.ts` is:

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

Tinfra chooses a port, starts the service and releases it after the test session. A test can request that binding in `api.test.ts`:

```ts
import assert from 'node:assert/strict';
import { nodeTest } from 'tinfra/node-test';
import lq from './tinfra.config.ts';

const test = lq.test(nodeTest);

test('the API responds', { needs: ['api'] }, async ({ api }) => {
  const response = await fetch(api.url);
  assert.equal(response.status, 200);
});
```

Run `npm run test:integration`. This example expects the service to return HTTP 200 at `/`; it does not generate a contract. For a typed HTTP client, see the [manual contract example](examples/http/README.md).

### Compose helpers with `pipe`

When a project is assembled from helper functions that each add bindings, `pipe` lists them in the order they apply instead of nesting them inside out:

```ts
import { docker, external, tinfra } from 'tinfra';
import type { Bindings, Tinfra } from 'tinfra';

const withDb = <B extends Bindings>(t: Tinfra<B>) =>
  t.bind('db', external({ url: process.env.DATABASE_URL ?? '' }));
const withCache = <B extends Bindings>(t: Tinfra<B>) =>
  t.bind('cache', external({ url: process.env.REDIS_URL ?? '' }));

export default tinfra.use(docker()).pipe(withDb).pipe(withCache);
```

`pipe(fn)` calls `fn` once, synchronously, with the same immutable project and returns what `fn` returns. Each step is type-checked against the previous one, as in `withCache(withDb(tinfra.use(docker())))`.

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
- **Tests:** select resources with `needs`, run with Vitest, `node:test` or `bun test`, and use the same project operations programmatically.
- **Web discovery:** inspect supported routes statically or opt in to consent-based browser observation. Observation is not a substitute for reviewing the resulting evidence.

For example, use the HTTP client without configuring a project:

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

Use Bun **1.4.2** and install the pinned dependencies:

```sh
bun install --frozen-lockfile
bun run verify:fast
```

Before the first `verify:fast` on a machine, prepare what CI prepares in its own steps; without them the checks fail for reasons unrelated to your change:

- **Go 1.27.4**, as in CI. The Go analyzers and `bun run test:distribution` build with `GOTOOLCHAIN=local`, so an older Go fails with `go.mod requires go >= 1.27.0` instead of downloading a newer one.
- **The React Router example's `node_modules`**: `bun tooling/distribution/src/consumer/prepare-example.ts "$NODE" "$(dirname "$NODE")/../lib/node_modules/npm/bin/npm-cli.js"`, where `NODE` is the absolute path of the real `node` binary. With a version manager, `command -v node` returns its shim; use the manager's own lookup, such as `mise which node`.
- **The documentation site**: `cd website && bun install --frozen-lockfile && bun run build`. The lint of generated files reads its TypeScript configuration and built types.

`bun run typecheck` generates the examples' models before type checking them; a bare `tsc --noEmit` before that reports errors under `examples/` because those generated files do not exist yet.

`verify:fast` runs the repository's build, formatting, architecture, OpenSpec, API, lint, type and test checks. Public API changes require maintainer review; the check fails until approved baselines are updated. See the [foundation decision](docs/decisions/0001-engineering-foundation.md) and [Phase 0 plan](docs/decisions/0002-phase-zero-plan.md) for the accepted foundation and repository protection deviation.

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
