---
title: Test a site in a browser
description: Test web applications with Tinfra's semantic browser clients, Playwright or Puppeteer, and review discovered page evidence.
---

Use `tinfra` to exercise a site through a generated web model. Declare the service and its semantic page model once, then write ordinary assertions against the browser client. You need an application command, a web contract and a supported browser driver; you can also review discovery evidence before declaring a model. The built-in `playwright()` and `puppeteer()` drivers load their SDK and browser lazily. Puppeteer uses Chromium; `PUPPETEER_EXECUTABLE_PATH` can select its executable. On first Chromium use, Tinfra reuses a compatible local or cached browser or downloads the driver's pinned revision. The download needs network access, and Tinfra does not install missing operating-system libraries. Firefox and WebKit require explicit Playwright installations.

## Bind a browser client

This configuration follows the [Next.js SSR example](https://github.com/Luqueee/tinfra/tree/main/examples/next-ssr). Its checked-in `web-contract.json` declares the `home` page and its semantic elements.

```ts
import { tinfra, service, playwright, webClient } from 'tinfra';

export default tinfra.bind(
  'site',
  service({
    command: ['npm', 'run', 'dev'],
    port: 3100,
    ready: { type: 'http', path: '/', timeoutMs: 60_000 },
  }),
  {
    source: { kind: 'web', path: 'web-contract.json' },
    clientScope: 'test',
    client: webClient({ driver: playwright(), model: 'site', root: new URL('.', import.meta.url) }),
  },
);
```

Run `tinfra generate site` before testing. It produces `.tinfra/site/web.ts` and an ownership manifest; `tinfra generate site --check` checks the generated model without starting the app. A test-scoped client gives each test its own browser client while the service keeps its normal lifecycle.

```ts
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

t.test(vitest)('greets after hydration', { needs: ['site'] }, async ({ site }) => {
  const home = await site.client.open('home');
  expect(await home.text('greeting')).toBe('Hello, stranger!');
  await home.fill('name', 'Ada');
  await home.click('greet');
  expect(await home.text('greeting')).toBe('Hello, Ada!');
});
```

Run `tinfra test`. Prefer accessible roles and names, labels, test IDs, then text when declaring locators; raw CSS and positional selectors are not part of the portable locator API. Pages opened separately are isolated in the example. For SSR, also fetch `site.url` and inspect the HTML before browser interaction: a hydrated page alone does not prove what the server rendered. See the [complete Next.js example](https://github.com/Luqueee/tinfra/tree/main/examples/next-ssr).

## Static routes and observed pages

`tinfra discover-web` prints static route evidence and limitations as JSON; it neither starts the app nor changes a contract. The supported static subset covers Next.js App Router and React Router v7 Framework route files and configuration. Dynamic routing, rewrites and custom roots may be incomplete. Evidence is not a declared page or proof of reachability or authentication. With exactly one supported target and no configured web source, `tinfra generate` writes static evidence under `.tinfra/web-discovery/`; multiple targets require an explicit web contract. `--type web` selects web discovery, not a particular target.

A reviewed JSON contract can declare pages and semantic locators. You may copy selected `routeEvidence` into it, then use `routeAssociations` to associate a declared `pageId` with the evidence `subject` and provenance `source`. Declare the page's `route` explicitly, for example `{ "pattern": "/users/:id", "parameters": ["id"] }`. Generation reports conflicting, ambiguous or unmatched evidence in `routeDiagnostics`; discovery does not rewrite declared routes. Opaque facts remain diagnostics rather than executable locators.

For runtime observation instead of a JSON input, configure a direct `service` with an explicit command, `cwd`, fixed port and HTTP readiness check, and use `source: { kind: 'web', driver: 'playwright' }` (or `'puppeteer'`). See the [React Router SSR example](https://github.com/Luqueee/tinfra/tree/main/examples/react-router-ssr) and [observed SSR example](https://github.com/Luqueee/tinfra/tree/main/examples/observed-ssr). `tinfra generate` or `tinfra test --generate` requests interactive consent before starting only the selected service and a dedicated browser; noninteractive runs and declined consent fail closed. Browser JavaScript and traffic can have effects or disclose data. Browser observation does not capture requests made on the server during SSR, and observed facts are evidence, not authoritative declarations.

Ordinary `tinfra test` can reuse consistent saved observations after checking their manifest, hashes and verifiable static evidence. It warns that live state and all application/configuration changes have not been verified. Missing, edited or locally stale artifacts fail before resources start. `tinfra generate --check` remains offline and reports live-only evidence as unknown, not stale. If generation refuses to overwrite an edited or handwritten artifact, review ownership instead of deleting the file blindly; regenerate after resolving the conflict.

For an already running application, `observeWebAdapter` takes a target and an explicit consent callback. Its defaults bound observation to 25 attempted pages, depth 2, 30 seconds, 200 semantic elements and 100 links per page; `limits` can override them. `containsProtected` can filter protected text, but visible names and paths may still contain sensitive data. It does not stop the borrowed application or click, fill or submit controls.
