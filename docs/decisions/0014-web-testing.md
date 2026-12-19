# 0014 — Web testing: browser port, web model and framework detection

Status: proposed (draft). Nothing here is approved: the decisions listed at the end need maintainer approval before any implementation. Behavior changes follow OpenSpec, one phase per pull request.

## Context

The specification schedules a browser adapter in Phase 3 ("a browser adapter using Playwright and explicit page/request models"), lists web route and page definitions as a contract source (§6.3) and requires runtime verification of what a frontend really sends (§10.5: the browser's `/users/:id` request carries the created user's ID, not a guild's). Applications under test may use any language or framework (§1): a frontend must not need a Tinfra SDK to be tested.

What already exists and is reused:

- `service` starts any local process (a launcher such as `pnpm dev` is allowed; the process group is stopped on release), hands it a free port through `{port}` and exposes `url` (ADR 0010).
- `tinfra.value(name, factory, { scope, needs })` builds values in the test process for the `session`, `suite` or `test` scope and disposes them with `Symbol.asyncDispose` (ADR 0012).
- `bind(name, resource, { client })` accepts a client factory; `Generated` clients are bound with the HTTP-only `bindService`.
- `SourceAdapter` (`@tinfra/discovery`): `discover`, `fingerprint` (`undefined` disables caching) and diagnostics; `tinfra generate` writes `.tinfra/<name>/contract.ts`; `TinfraSources` is augmentable.
- `@tinfra/kit` `inspect` reads `package.json` scripts (`start|dev|serve|server`) without running project code and reports `starts`, `buildsFirst` and `fixesPort`. It does not detect the package manager, and its `via` is the description `npm run <script>`, not an executable command.
- `@tinfra/containers` is the precedent for a capability package: the port lives with its conformance suite, engines are values, and the optional peer is loaded on first use.

Two problems are not solved by anything above. A test that drives a browser with `getByTestId` breaks whenever an identifier changes, and a user should not have to write identifiers, selectors or page models to get started.

Precedents reviewed: Playwright locators and ARIA snapshots, Testing Library's queries by role and accessible name, Pact/Schemathesis-style generated contracts for the API side, the Next.js Adapters API (`onBuildComplete`, `NEXT_ADAPTER_PATH`), and React 19, which removed `_debugSource` and documents the Fiber structure as internal and unstable.

## Decision

### 1. Shape: values, no change in `tinfra` or `@tinfra/runtime`

No provider needs a browser, so it is **not** a runtime capability. The browser is a value built in the test process; the technology is passed in as a value (`playwright()`), like `t.test(vitest)`. The frontend under test is an ordinary `service` (or `external`, or a container) that exposes `url`.

```ts
export default tinfra
  .use(docker())
  .bind('db', postgres())
  .bind('api', ({ db }) => service({/* ... */}), { contract })
  .bind(
    'app',
    ({ api }) =>
      service({
        command: ['pnpm', 'dev'],
        cwd: './frontend',
        env: { PORT: '{port}', API_URL: ref(api, 'url') },
        ready: { type: 'http', path: '/' },
      }),
    { source: { kind: 'web' } },
  )
  .value('browser', () => launch(playwright()), { scope: 'session' })
  .value('page', ({ app, browser }) => browser.page({ baseUrl: app.url }), {
    scope: 'test',
    needs: ['app', 'browser'],
  });
```

One browser per worker (`session`), one isolated context per test (`test`): cookies and storage never leak between tests, and everything is released even if the test fails.

### 2. The browser port

`@tinfra/web` owns a small port and its conformance suite. It does not mirror a vendor API.

```ts
export interface WebDriver<Native = unknown> {
  readonly name: string;
  launch(
    options: LaunchOptions,
    ctx: { readonly signal: AbortSignal },
  ): Promise<WebBrowser<Native>>;
}
export interface WebBrowser<Native = unknown> extends AsyncDisposable {
  newContext(options?: ContextOptions): Promise<WebContext<Native>>;
  close(): Promise<void>; // idempotent
}
export interface WebContext<Native = unknown> extends AsyncDisposable {
  readonly events: AsyncIterable<WebEvent>;
  newPage(): Promise<WebPage<Native>>;
  close(): Promise<void>; // idempotent
}
export interface WebPage<Native = unknown> {
  readonly native: Native; // typed escape hatch, owned by the adapter
  goto(url: string, o?: { readonly signal?: AbortSignal }): Promise<void>;
  locate(locator: Locator): WebElement;
  url(): string;
}
```

`WebElement` offers `click`, `fill`, `text`, `waitFor`. Anything richer goes through `native`, so the port stays minimal instead of re-wrapping a browser library.

The first engine is Playwright; the second technology that must pass the same conformance unchanged is Puppeteer (CDP). Engines live next to the port. `tinfra` installs both SDKs and loads only the selected SDK on launch. Chromium launch reuses an explicit compatible executable or compatible browser cache when available; otherwise it obtains the selected SDK's pinned revision using the vendor installer. Downloads do not happen on import, package install or before live observation consent. Non-Chromium variants retain their explicit installation behavior.

### 3. Locators are semantic, never identifiers

```ts
type Locator =
  | { by: 'role'; role: string; name?: string; exact?: boolean }
  | { by: 'label'; label: string }
  | { by: 'testId'; id: string }
  | { by: 'text'; text: string };
```

Preference order: role and accessible name, then label, then `testId`, then text. CSS classes and positional selectors are not part of the port. An element with only a brittle locator produces a diagnostic that says what to add (an accessible name, an `aria-label`). The conformance suite checks that every engine resolves `role` and `name` identically on a self-contained fixture page.

### 4. Observation and relationship assertions

The context records what the browser actually sent, as typed events (`request`, `response`, `failed`, `pageerror`) with a sequence number and the label `evidence: 'observed'` (§8.3). Defaults: `fetch` and XHR only; `authorization`, `cookie`, `set-cookie` and `proxy-authorization` are redacted; bodies are off unless `observe.bodies` sets a limit; the buffer is bounded and counts dropped events.

```ts
await page.requests
  .expect({ method: 'GET', path: '/api/users/:id' })
  .toCarry({ path: { id: created.id } });
```

`expect` waits up to a deadline and, on failure, lists what was observed, so "never requested" differs from "requested with another value". This is the first executable guarantee of the future `relation` API (§8.2). Matching by operation through the HTTP contract's route templates comes after it. Requests made by a server (SSR) are not visible to the browser; the limit is documented, not hidden.

### 5. The web model

A generated, typed, committed model replaces strings in tests, the same way `tinfra generate` replaces hand-written clients.

```ts
// .tinfra/app/web.ts — generated, never edited
export const model = webModel({
  routes: { users: '/users', user: '/users/:id' },
  pages: {
    users: {
      route: 'users',
      elements: {
        newUserButton: {
          by: 'role',
          role: 'button',
          name: 'New user',
          evidence: ['observed', 'source-ast'],
          at: 'app/users/page.tsx:41',
        },
      },
    },
  },
});

// test
const users = await page.open(model.pages.users);
await users.newUserButton.click(); // a removed element does not compile
```

The portable representation is `WebContract` (routes, pages, elements with locators, components, provenance), a new module of `@tinfra/contracts` (§6.3). Importers produce it, a generator writes `.tinfra/<name>/web.ts`. Typing and drift:

- A removed or renamed element fails type checking, not a run.
- `tinfra generate --check` compares the model with the live application without writing and fails on drift.
- Regeneration is never implicit in CI. A missing model is generated on first use; an existing one is only compared. A changed model is reviewed in the pull request. Self-healing at run time is rejected (§8.4: expected outcomes are not rewritten from observed behavior).

### 6. The detection ladder

Tinfra resolves the highest level available and degrades without failing; the user may cap it with `level`.

| Level        | Learns                                                       | How                                                                     | Runs project code                      |
| ------------ | ------------------------------------------------------------ | ----------------------------------------------------------------------- | -------------------------------------- |
| N0 observe   | Pages, elements, accessible names                            | Starts the app, follows same-origin links, reads the accessibility tree | The app already started by the session |
| N1 routes    | Exact route table, typed params, source file per page        | Reads the file system and the framework's route conventions             | No                                     |
| N2 structure | Roles, labels, names, handlers, components, with `file:line` | AST (TypeScript, `@vue/compiler-sfc`, Svelte compiler)                  | No                                     |
| N3 compiler  | Routes after compilation                                     | Framework hook, e.g. Next Adapters API through `NEXT_ADAPTER_PATH`      | Yes, a build                           |
| N4 anchor    | A locator for elements with no semantic one                  | Build-time annotation in test builds only                               | Yes                                    |

Facts carry their provenance (`framework-routes`, `source-ast`, `observed`, `compiler`). Authority depends on the fact: what is on screen is what was observed, where it lives is the source or the compiler, which routes exist is the framework's table with observation as fallback. A conflict is a diagnostic, never a silent winner. What cannot be resolved (i18n names, dynamic components) is marked `opaque` with a diagnostic and never approximated.

N3 and N4 run project code, so they follow the consent model of `@tinfra/kit`'s `probe`: nothing runs without an explicit flag, and the output lists exactly what would run. Project text is data, not instructions.

### 7. Framework adapters

A framework is a value that implements a port, not a package per technology. The existing source adapter gains capabilities:

```ts
export interface WebFrameworkAdapter {
  readonly kind: string;
  readonly version: string; // invalidates the cache
  readonly provides: readonly ('start' | 'routes' | 'structure' | 'build-hook')[];
  /** Cheap, reads files only, runs nothing. */
  detect(project: ProjectFiles): { confidence: number; evidence: readonly string[] } | undefined;
  start?(project: ProjectFiles): StartPlan;
  routes?(ctx: SourceContext): Promise<ImportResult<RouteFacts>>;
  structure?(ctx: SourceContext): Promise<ImportResult<StructureFacts>>;
  hook?(ctx: SourceContext): BuildHook; // { env, collect() }
}
```

`kind: 'web'` is the automatic resolver, not a framework: `{ kind: 'web' }`, `{ kind: 'web', level: 'routes' }` or `{ kind: 'web', framework: 'next' }`. The resolver picks, per capability, the best adapter, merges the facts and reports the levels reached. Unknown frameworks still work through N0.

Initial order: generic N0 and N1; Next (N1, later N3 through the Adapters API); the Vite family (React, Vue, Svelte, SvelteKit, Astro and Nuxt share Vite's plugin standard) for N2 and, later, N4. Every adapter passes a conformance suite on a minimal, public fixture application; none depends on a private workspace.

### 8. Starting the frontend

Reading `package.json` is the job of `tinfra init` (`@tinfra/kit`: `inspect`, `plan`, `write`), once. It writes the `service` into `tinfra.config.ts`, which then belongs to the developer. The model generator does not need to know how the app starts.

The command can be a launcher (`['pnpm', 'dev']`). The real difficulty is the port: Tinfra hands out a free port and the dev server must honor it, and each framework receives it differently (an environment variable for some, `--port` and `--strictPort` for others, with package-manager-specific argument forwarding). That knowledge belongs to the adapter's `start`, which returns the command (from the lockfile or `packageManager`) and how the port is given (`env`, `args` or `fixed`). A script that fixes its own port (`fixesPort`) is reported, because it cannot run in parallel (§4.3). `inspect` gains package-manager detection and returns an executable command, not only a description. `tinfra generate --check` reports when the written command no longer matches what is detected.

### 9. Components

N2 reads components with the TypeScript AST: PascalCase functions returning JSX, `file:line`, props from the type checker, usage sites, and the host elements they render to a bounded depth.

```ts
components: {
  UserCard: { at: 'src/UserCard.tsx:12', props: { user: 'User' }, root: { by: 'role', role: 'article' }, usedIn: ['users', 'user'] },
}
```

Finding a component instance in the browser uses its **semantic root** (role and name) or, when that is ambiguous, an **anchor** that Tinfra injects in test builds (N4); never the React Fiber, whose structure React documents as internal. Props type the query and are matched against what is visible; they are not read from component state. Limits are recorded as `opaque`: library components (the AST does not enter `node_modules`), HOCs, render props, polymorphic `as`, `React.lazy`, and Server Components (only their output exists in the browser).

## Packages and modules

`@tinfra/web`, with modules `driver` (port and conformance), `observation`, `session` and `engines/<engine>` (containers layout). It depends on `effect` and optional peers only: not on `tinfra` or `@tinfra/runtime`, and `tinfra` does not import it. The minimal HTTP and gRPC path pulls no browser, as the specification requires. `WebContract` is a module of `@tinfra/contracts`. The framework adapters and the resolver extend the discovery packages. Lifecycle is written with Effect inside and exposed as Promises at the edge; the engine modules are registered `effectExecution`. This ADR registers no module; registration is the maintainer's.

## Order of work

1. Maintainer approval of this ADR; delta specs for the new capability.
2. Port with `Locator`, observation model and conformance suite; an in-memory driver only to test observation, never offered as an engine.
3. Playwright engine passing the conformance suite, in its own CI job with the browser cached.
4. `WebContract`, generator and `tinfra generate --check`; `kind: 'web'` with N0 and N1 and the level report; the `start` capability and package-manager detection in `inspect`.
5. N2 for JSX (the React family), then components.
6. Self-contained example and installed-consumer test with npm and pnpm.
7. `toCarry` and matching by operation.
8. Second engine (Puppeteer), additional adapters, N3 for Next, N4 only after measuring how many elements have no semantic locator.

## Out of scope

Visual regression, screenshots as assertions, a browser in a container as a launch mode (the host is not reachable from it by default), cross-browser matrices beyond what the engine offers, mobile devices, building a browser or accessibility engine, and run-time self-healing.

## Risks

- **CORS.** A frontend on one loopback port calling an API on another needs the dev server's proxy or the API's CORS configuration; Tinfra cannot fix it.
- **CI weight.** Browsers are large; they live in their own job, so `verify:fast` needs none.
- **Orphans.** A hard kill of the host leaves browser processes, as it leaves processes today; a reaper like the container one is to be evaluated.
- **Maintenance.** Each adapter depends on APIs it does not own; supported version ranges are pinned and tested on fixtures.
- **Observed generation is not a pure function of the source.** N0 disables caching and depends on seeded state; unreached states are reported.
- **Blind regeneration hides regressions.** A bug that removes a button is accepted if someone regenerates; the policy in §5 is what prevents it.
- **Accessible names are user-visible.** Changing a label is still a change; the model confines the fix to one generated file.
- **IPv4 and IPv6.** A dev server listening only on `::1` fails readiness; the existing `other-address` diagnosis applies.
- **TLS.** `ignoreHTTPSErrors` is explicit and scoped, never a default.

## Decisions needing approval

| #   | Decision                                                                                                  | Recommendation                                                 |
| --- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| D1  | Package `@tinfra/web`, port `WebDriver`, registry profile, `playwright()` exported from the barrel        | Yes, following `@tinfra/containers`                            |
| D2  | Minimal portable page surface plus typed `native`                                                         | Yes                                                            |
| D3  | Browser and page as `tinfra.value`s instead of a client per binding                                       | Yes: explicit, no hidden state, no core change                 |
| D4  | Second technology for the port                                                                            | Puppeteer (CDP)                                                |
| D5  | Default evidence policy                                                                                   | `fetch` and XHR, redaction on, bodies off                      |
| D6  | Browser binaries                                                                                          | Never downloaded implicitly; reported with the install command |
| D7  | Semantic `Locator` instead of selector strings                                                            | Yes, in the order of §3                                        |
| D8  | `WebContract` as a module of `@tinfra/contracts`                                                          | Yes, small                                                     |
| D9  | Client binding for a generated model: a client factory first, opening `Generated` only if that is awkward | Client factory first                                           |
| D10 | First source                                                                                              | `observe`; static adapters later with the same representation  |
| D11 | Registration of the new modules and discovery adapter                                                     | Maintainer                                                     |
| D12 | `WebFrameworkAdapter` with capabilities, resolver and provenance merge                                    | Yes                                                            |
| D13 | `kind: 'web'` with optional `level` and `framework`                                                       | Yes                                                            |
| D14 | Adapter order                                                                                             | N0 and N1 generic, Next, then the Vite family                  |
| D15 | Next hook through `NEXT_ADAPTER_PATH`                                                                     | Yes, with consent and a pinned version range                   |
| D16 | Build-time anchor (N4) as a fallback for elements with no semantic locator                                | Late phase, after measuring                                    |
| D17 | `inspect` detects the package manager and returns executable commands; `start` belongs to the adapter     | Yes                                                            |

## To verify before accepting

These come from reading documentation or from experience and have not been run in this repository; each needs a spike.

- The Playwright and Puppeteer behavior assumed by the port (request events, accessibility snapshots, abort during launch).
- That `tinfra generate` and `.tinfra/<name>/` can hold a non-HTTP artifact without changing `@tinfra/cli`.
- Stability of the Next Adapters API across versions, and whether route data can be collected under `next dev` (`onBuildComplete` is documented for builds).
- That a wrapper configuration can inject the Vite plugin without editing the user's configuration.
- How each framework honors `PORT` and `--port`, and how each package manager forwards arguments.
- Where a client built for a binding lives in the scope tree, to confirm D3's browser sharing.
