---
title: 'Requirements and compatibility'
description: 'Check which runtime, test runner and tools each Tinfra feature needs before you install it.'
group: Get started
order: 15
seoTitle: 'Requirements for Node.js, test runners and Docker features | Tinfra'
---

The published CLI examples use Node.js 24 and rely on [test inference](/docs/tinfra/guides/projects#how-tinfra-infers-what-a-test-uses), which is enabled by default. The other tools you need depend on the runner and the resources your tests use.

To reproduce an example, compare the installed package (`npm ls tinfra`) with the default npm release (`npm view tinfra version`). Use the [tagged examples](/docs/tinfra/examples/catalog) for the corresponding release. The `main` branch can include unreleased changes.

## Runtime and runners

| You use                  | You need                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `npx tinfra create demo` | Node.js 24 with npm, access to the npm registry. No Docker                              |
| Vitest                   | `vitest` 5 and `@tinfra/cli`, the same version as `tinfra`, as development dependencies |
| `node:test`              | `tinfra test --runner=node:test`                                                        |
| `bun:test`               | Bun 1.5.0 or newer on your `PATH`                                                       |

The package containing `tinfra.config.ts` needs `"type": "module"` in `package.json` because the configuration is an ES module.

## Features that need other tools

| Feature                                                                                 | Needs                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `service()`, `job()`, `external()`, `value`, `http.client`, `network()`                 | Nothing beyond Node.js and the program you start                                                                                                                                          |
| `container()`, `postgres()`, `mysql()`, `mongo()`, `redis()`, `valkey()`, `dragonfly()` | A reachable Docker daemon                                                                                                                                                                 |
| `compose()`                                                                             | Docker with the Compose plugin                                                                                                                                                            |
| A Go service or Gin and Fiber sources                                                   | Go 1.25 or newer                                                                                                                                                                          |
| Browser tests                                                                           | The driver SDKs ship with Tinfra. Chromium may download on first use. Check [browser prerequisites](/docs/tinfra/guides/browser#before-you-start) for system libraries and other engines. |
| PostgreSQL or MySQL migrations                                                          | Tinfra includes its drivers. If your migration imports `pg` or `mysql2`, declare that package in your own project too.                                                                    |

The introductory demo starts a local process. Adding a containerized database to that project introduces a Docker dependency even if the application still runs locally.

## Install

For a Vitest project, install the runner and both Tinfra packages as development dependencies:

```sh title="Terminal"
npm install --save-dev tinfra @tinfra/cli vitest@5
```

To try Tinfra without configuring a project first, [run your first test](/docs/tinfra/first-test) with the generated demo.
