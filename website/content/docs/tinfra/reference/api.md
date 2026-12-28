---
title: 'Public API'
description: 'Find the public exports of each Tinfra package and the report that gives their exact signatures.'
group: Reference
order: 505
seoTitle: 'Public TypeScript API reference | Tinfra'
---

Import project and resource definitions from `tinfra` and the test adapter from the subpath for your runner. For example, a Vitest project imports `service` from `tinfra` and `vitest` from `tinfra/vitest`.

The tables list the main exports by package and area. Each API report is generated from the released source and includes the complete public signatures and documentation comments.

| Import               | Exports                                                                                                                               | Report                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `tinfra`             | Everything in the table below                                                                                                         | [index.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/index.api.md)                |
| `tinfra/vitest`      | `vitest`, `sweep`                                                                                                                     | [vitest.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/vitest.api.md)              |
| `tinfra/node-test`   | `nodeTest`                                                                                                                            | [node-test.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/node-test.api.md)        |
| `tinfra/bun-test`    | `bunTest`                                                                                                                             | [bun-test.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/bun-test.api.md)          |
| `@tinfra/kit`        | `inspect`, `plan`, `validate`, `write`, `probe`, `ref`, `secret`, `workspace`, `serviceFromStartPlan`, `compareStartPlan`, `KitError` | [kit index.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/kit/etc/index.api.md)               |
| `@tinfra/workspaces` | `workspaces`, `nestlet`, `sshDocker`, `microsandbox`                                                                                  | [workspaces index.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/workspaces/etc/index.api.md) |

## Main exports of `tinfra`

| Area                     | Exports                                                                                                                                                                       | Source                                                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Project and execution    | `tinfra`, `ref`, `template`, `handle`, `generated`, `plan`, `select`, `withSession`, `TinfraError`, `CycleError`, `ResourceError`                                             | [`runtime`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/runtime)                     |
| Processes and containers | `service`, `serviceWith`, `job`, `port`, `logs`, `container`, `external`                                                                                                      | [`runtime`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/runtime)                     |
| Engines and databases    | `docker`, `testcontainers`, `postgres`, `mysql`, `mongo`, `redis`, `valkey`, `dragonfly`, `defineContainerResource`                                                           | [`infrastructure`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/infrastructure)       |
| Clients and contracts    | `http`, `createHttpClient`, `grpc`, `defineHttpContract`, `mergeContracts`, `playwright`, `puppeteer`, `launch`                                                               | [`protocols`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/protocols)                 |
| Network faults (preview) | `network`, `Fragile`                                                                                                                                                          | [`protocols/network`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/protocols/network) |
| Concurrency (preview)    | `atOnce`                                                                                                                                                                      | [`protocols/at-once`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/protocols/at-once) |
| Sources and generation   | `importOpenApi`, `importDescriptorSet`, `expressSourceImporter`, `fastifySourceImporter`, `ginSourceImporter`, `fiberSourceImporter`, `nextAppRouter`, `reactRouterFramework` | [`sources`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/sources)                     |
| Project operations       | `compose`, `inspect`, `validate`, `write`, `secret`, `workspace`, `testProjects`, `generateProjects`, `introspectProject`, `doctorProjects`, `checkProjects`, `cleanProjects` | [`project`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/project)                     |
| Generated files          | `generateClient`, `generateOpenApi`, `checkGenerated`, `writeGenerated`                                                                                                       | [`artifacts`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/artifacts)                 |

If you're implementing an adapter, use the package report to look up driver types and conformance functions. The source links above identify the implementation directories, not additional import paths.

For usage examples, see the guides to [resources](/guides/resources), [HTTP](/guides/http-contracts), [network failures](/guides/network-failures) and [concurrent operations](/guides/concurrent-operations). The [CLI reference](/reference/cli) lists the commands for running project operations from a terminal.
