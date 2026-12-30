---
title: Discover pages from an application
description: Collect route evidence from source files or a running application and compare it with your web contract.
group: Guides
order: 52
---

Discovery collects evidence about an application: the routes its source files describe, or what a browser saw while it was running. That evidence does not declare pages and does not prove that a route is reachable; you decide what goes into your web contract. To write a test, see [Test a site in a browser](/guides/browser).

## List routes without starting the app

In the project directory, run:

```sh title="Terminal"
npx tinfra discover-web
```

For the [Next.js example](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/next-ssr) it prints:

```json title="Output"
{
  "level": "N1",
  "routeEvidence": [
    {
      "subject": "/",
      "route": {
        "pattern": "/",
        "parameters": []
      },
      "file": "app/page.tsx",
      "provenance": {
        "kind": "static",
        "source": "app/page.tsx"
      }
    }
  ],
  "diagnostics": [],
  "conflicts": []
}
```

The command reads the route files and configuration of Next.js App Router and React Router v7 Framework applications. Because nothing runs, dynamic routing, rewrites and custom roots can be missing or incomplete, so compare the list with the application.

With exactly one supported target and no web source in the config, `tinfra generate` writes this evidence under `.tinfra/web-discovery/`. With several targets, you need an explicit web contract. `--type web` selects web discovery, not one of the targets.

## Add evidence to a contract

Copy the entries you want into `routeEvidence` in your contract, and use `routeAssociations` to link a declared `pageId` to an evidence `subject` and `source`. You still declare the page's route yourself, for example `{ "pattern": "/users/:id", "parameters": ["id"] }`. Generation never rewrites a declared route. Instead, it reports conflicting, ambiguous and unmatched evidence in `routeDiagnostics`; check those entries and correct the contract or the association. Facts that cannot be turned into a locator stay as diagnostics.

## Observe the running application

To record what the running application shows, give the binding a driver instead of a contract path: `source: { kind: 'web', driver: 'playwright' }`, or `'puppeteer'`. The binding must be a `service` with an explicit command, `cwd`, fixed port and HTTP readiness check; [Test a site in a browser](/guides/browser) has a complete config and test. Then run:

```sh title="Terminal"
npx tinfra test --generate
```

`tinfra test --generate` asks for consent in the terminal before it starts that service and a separate browser. It fails if there is no terminal or if you decline. `tinfra generate` never observes, so for a site with no Next.js or React Router route files it fails with `No supported web target found`.

> Before you consent: page JavaScript and network requests run normally, so observation can change data or disclose it.

Observation does not see requests that the server makes while rendering, and what it records is evidence, not a declared model.

`tinfra test` reuses a saved observation only with complete static route coverage and matching files, hashes and manifest. Even then, it warns that it did not verify the live application. `tinfra generate --check` stays offline and cannot certify live evidence. The plain Node server in the browser guide has no supported static route tree, so both commands report stale files for it. Run `tinfra test --generate` each time, or declare a contract for CI.

Examples: [React Router SSR](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/react-router-ssr) and [observed SSR](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/observed-ssr).

## Observe an application that already runs

If you start the application yourself, call `observeWebAdapter` from code with a target URL and a consent callback. It leaves the application running and does not click, fill or submit anything. With the [browser guide's server](/guides/browser#start-from-a-page) running, this script prints what it observes:

```ts title="observe.ts"
import { playwright } from 'tinfra/engines';
import { resolveWebDiscovery } from 'tinfra/codegen';
import { sourceAdapters } from 'tinfra/adapters';

const observer = sourceAdapters.observeWeb(playwright(), {
  target: 'http://127.0.0.1:3100/',
  consent: () => process.argv.includes('--yes'),
});
const { evidence, diagnostics } = await resolveWebDiscovery([observer], {
  cwd: process.cwd(),
  signal: AbortSignal.timeout(60_000),
  levelCap: 'N1',
});
console.log(evidence, diagnostics);
```

```sh title="Terminal"
node observe.ts --yes
```

Without `--yes`, the callback declines and no browser starts. Observation is bounded, so a large site may be recorded only in part. You can change these `limits`:

| Limit      | Default                         |
| ---------- | ------------------------------- |
| `pages`    | 25 attempted navigations        |
| `depth`    | 2 links from the target         |
| `timeMs`   | 30000, including browser launch |
| `elements` | 200 per page                    |
| `links`    | 100 per page                    |

`containsProtected` filters protected text, but visible names and paths can still hold sensitive data, so review the output before you share or commit it.
