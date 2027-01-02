---
title: Test a site in a browser
description: Generate a typed page model from a running site and assert on it through a browser client backed by Playwright or Puppeteer.
group: Guides
order: 50
---

Use `web.bind` when a test has to click and type. With your consent, Tinfra opens your running site, records its pages and elements, and generates a typed client from what it found, so you don't write selectors. The generated model describes what the browser saw during that observation; your test assertions still decide what the site should do.

## Before you start

You need Node.js 24 and an interactive terminal for the consent prompt. In an empty directory:

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install -D tinfra @tinfra/cli vitest@5
```

The first time it needs Chromium, the driver reuses a compatible local or cached browser, or downloads the revision it is pinned to, which requires network access. It does not install missing operating-system libraries, so install those yourself. Puppeteer uses Chromium, and `PUPPETEER_EXECUTABLE_PATH` selects its executable. Firefox and WebKit need an explicit Playwright installation.

## Start from a page

Observation works with any server that listens on a fixed port. The following one serves a labelled input, a button and a paragraph with a test ID:

```ts title="server.ts"
import { createServer } from 'node:http';

const page = `<!doctype html>
<html lang="en">
  <head><title>Greeter</title></head>
  <body>
    <label for="name">Your name</label>
    <input id="name">
    <button type="button">Greet</button>
    <p data-testid="greeting">Hello, stranger!</p>
    <script>
      document.querySelector('button').onclick = () => {
        const name = document.querySelector('input').value;
        document.querySelector('p').textContent = 'Hello, ' + name + '!';
      };
    </script>
  </body>
</html>`;

createServer((_req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(page);
}).listen(3100, '127.0.0.1');
```

## Bind the client

Here `source` names a browser driver instead of a contract file, which tells Tinfra to build the model by observing the application. Observation needs a `service` with an explicit command, `cwd`, fixed port and HTTP readiness check. `web.bind` takes the browser engine and opens the service's `url` endpoint, so the service declares it. Every test gets its own browser contexts.

```ts title="tinfra.config.ts"
import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';
import { playwright } from 'tinfra/engines';
import { web } from 'tinfra/protocols';

export default tinfra.bind(
  'site',
  service({
    command: ['node', 'server.ts'],
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    listen: { port: 3100 },
    endpoints: { url: { protocol: 'http' } },
    ready: { type: 'http', path: '/', timeoutMs: 60_000 },
  }),
  {
    source: { kind: 'web', driver: 'playwright' },
    client: web.bind(playwright()),
  },
);
```

## Write the test

The test imports `project` from the view that generation writes in `.tinfra/`, which types each client with its model. It refers to pages and elements by the IDs that observation generates:

The IDs come from what the browser saw, and `.tinfra/site/web.json` lists them after the first run. For this page they are:

| Element                    | ID                                     |
| -------------------------- | -------------------------------------- |
| The page at `/`            | `page-root`                            |
| Input labelled "Your name" | `element-textbox-your-name`            |
| "Greet" button             | `element-button-greet`                 |
| `data-testid="greeting"`   | `element-testid-greeting-18f6b0200b6f` |

```ts title="home.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import { project } from './.tinfra/project.mjs';

project.test(vitest)('greets by name', async ({ site }) => {
  const home = await site.client.open('page-root');
  const greeting = home.ui['element-testid-greeting-18f6b0200b6f'];
  expect(await greeting.text()).toBe('Hello, stranger!');
  await home.ui['element-textbox-your-name'].fill('Ada');
  await home.ui['element-button-greet'].click();
  expect(await greeting.text()).toBe('Hello, Ada!');
});
```

## Observe and run

```sh title="Terminal"
npx tinfra test --generate home.test.ts
```

Tinfra shows the command it will start and the target URL, then waits for you to type `yes`. It starts the service and a separate browser, follows links without clicking or filling anything, writes the model under `.tinfra/site/` and runs the test, which does the clicking and filling. Expect one passing test. Only `tinfra test --generate` observes here; `tinfra generate` does not observe a running site.

> Before you consent: page JavaScript and network requests run normally, so observation can change data or disclose it.

For this plain Node server, **keep `--generate` on subsequent runs**. It has no framework route files that Tinfra could check offline, so without the flag `tinfra test` reports stale generated files, even immediately after a passing run. On your own page, take the IDs from `.tinfra/site/web.json`, and don't edit generated files.

`home.ui` holds the page's elements. All of them have `text()` and `waitFor()`; buttons and links also have `click()`, and text inputs have `fill()`. With Playwright, `fill` waits for an input to become enabled, so a field that is disabled until hydration needs no extra wait. Each `open` is a new browser context, an independent user; close it early with `close()`, or leave it to the end of the test.

`home.goto(page)` navigates the same tab, keeping the session. `home.at(page)` waits for the application to show a page by itself, for example after a button submits a form, without navigating. Both return the view of that page, and the previous view refuses further actions. A page with route parameters takes them first: `client.open('user', { id: '7' })`. `client.open()` without a page opens the site's root with no model.

When two pages of a contract share a route pattern, give them a `marker`: the ID of an element that only that page has. A hydrated page does not show what the server sent, so to test server rendering, also `fetch(site.url)` and assert on the HTML.

## Check what the page calls

`page.observe` runs one action and returns the HTTP exchange it made the page perform, validated against your contract. Tinfra only watches: it sends, replays and modifies nothing. Pages from `web.launch` and views from `client.open` both have it.

```ts title="checkout.ts"
import { playwright } from 'tinfra/engines';
import { web } from 'tinfra/protocols';
import type { HttpContract } from 'tinfra/protocols';
import { z } from 'zod';

const shop = {
  createOrder: {
    method: 'POST',
    path: '/orders',
    responses: { 201: z.object({ id: z.string() }), 409: z.object({ reason: z.string() }) },
  },
  clearCart: { method: 'DELETE', path: '/cart', responses: { 204: undefined } },
} satisfies HttpContract;

await using browser = await web.launch(playwright());
await using page = await browser.page({ baseUrl: 'http://localhost:3000' });
await page.goto('/checkout');
const pay = () => page.locate({ by: 'role', role: 'button', name: 'Pay' }).click();

const order = await page.observe(shop.createOrder, pay);
console.log(order.expectStatus(201).data.id);
```

Pass a map to wait for several calls from one click. Each result keeps its own type:

```ts
const { createOrder, clearCart } = await page.observe(shop, pay);
```

To see what the page is told when a service behind your API fails, run the observation while [`http.faults`](/guides/network-failures) breaks that call: `lost.during(() => page.observe(shop.createOrder, pay))`. The page's exchange is your API's answer, never the call your server made.

The action runs once. The observation fails if a call is missing or if a second request matches the same operation. Tell two similar requests apart with `match: { headers }`, using headers that your page sets. Those that the browser adds, such as `cookie` or `origin`, are rejected.

Only requests to the origin the page is on count. For an API on another one, name it with `match.origin`. A map takes no `match`, so nest two calls to watch two origins during one click:

```ts
const auditLog = { method: 'POST', path: '/events', responses: { 202: undefined } } as const;

await page.observe(shop.createOrder, async () => {
  await page.observe(auditLog, pay, { match: { origin: 'http://localhost:4000' } });
});
```

Chromium, with Playwright or Puppeteer, reads request and response bodies. Add `request: { body: schema }` to validate and return what the page sent; a multipart body fails, because the browser leaves its files out. Firefox and WebKit cannot bound bodies, so a full observation fails before the click. Ask for status only, one operation at a time:

```ts
const seen = await page.observe(shop.createOrder, pay, { capture: 'metadata' });
console.log(seen.status, seen.source);
```

`source` says where the response came from: `network`, `cache`, `revalidated` or `service-worker`. Firefox and WebKit may report `unknown`.

Each body may be up to 1 MiB, and the observations running in one worker reserve at most 8 MiB, so one map holds at most eight operations. An observation waits 30 seconds by default; change it with `timeoutMs`, or cancel it with `signal`.

It does not see requests made by cross-origin iframes or workers. It also cannot read the bodies of a redirect, so observe one with `capture: 'metadata'`.

## When you need a non-interactive test

Observation asks for consent, so it cannot run in CI without an interactive terminal. There, declare a web contract instead. The [Next.js example](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/next-ssr) pairs a [contract file](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/examples/next-ssr/web-contract.json) with `source: { kind: 'web', path: 'web-contract.json' }`. In that project, `npx tinfra generate site` builds the model offline from the contract, and `npx tinfra generate site --check` detects drift between the two. Use the IDs from that contract, not the observed IDs above. A declared input gets `fill()` only when its element says `"control": "textInput"`.

## Static routes and observed pages

Tinfra can also list routes from Next.js and React Router source files without starting the application; see [Discover pages from an application](/guides/web-discovery). For framework setups with a browser test, see the [Next.js SSR](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/next-ssr) and [observed React Router SSR](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/observed-ssr) examples.
