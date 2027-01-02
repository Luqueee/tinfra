---
title: 'Public API'
description: 'Find the public exports of each Tinfra package and the report that gives their exact signatures.'
group: Reference
order: 505
seoTitle: 'Public TypeScript API reference | Tinfra'
---

Each domain has its own entry of the `tinfra` package. Import the `tinfra` object from `tinfra`, resources from `tinfra/resources`, engines from `tinfra/engines` and the test adapter from the entry of your runner. For example, a Vitest project imports `service` from `tinfra/resources` and `vitest` from `tinfra/vitest`. Importing an entry loads only what it needs.

Each API report is generated from the released source and includes the complete public signatures and documentation comments.

| Import               | Holds                                                                                                                                      | Report                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `tinfra`             | The `tinfra` object, `open`, references and base errors                                                                                    | [index.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/index.api.md)                |
| `tinfra/resources`   | What a project declares: services, containers, databases                                                                                   | [resources.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/resources.api.md)        |
| `tinfra/engines`     | Where containers and browsers run                                                                                                          | [engines.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/engines.api.md)            |
| `tinfra/protocols`   | Typed clients and their errors                                                                                                             | [protocols.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/protocols.api.md)        |
| `tinfra/checks`      | `check`: behaviour checks                                                                                                                  | [checks source](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/protocols/checks/public)    |
| `tinfra/codegen`     | Contracts and generated files                                                                                                              | [codegen.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/codegen.api.md)            |
| `tinfra/project`     | The CLI commands as functions                                                                                                              | [project.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/project.api.md)            |
| `tinfra/adapters`    | Extension points and their conformance suites                                                                                              | [adapters.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/adapters.api.md)          |
| `tinfra/vitest`      | `vitest`                                                                                                                                   | [vitest.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/vitest.api.md)              |
| `tinfra/node-test`   | `nodeTest`                                                                                                                                 | [node-test.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/node-test.api.md)        |
| `tinfra/bun-test`    | `bunTest`                                                                                                                                  | [bun-test.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/bun-test.api.md)          |
| `@tinfra/kit`        | `inspect`, `manifest`, `validate`, `write`, `probe`, `workspace`, `serviceFromStartPlan`, `compareStartPlan`, `components`, `ProjectError` | [kit index.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/kit/etc/index.api.md)               |
| `@tinfra/workspaces` | `workspaces`, `nestlet`, `sshDocker`, `microsandbox`                                                                                       | [workspaces index.api.md](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/workspaces/etc/index.api.md) |

## Main exports of `tinfra`

| Import             | Exports                                                                                                                                                                                                                                            | Source                                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `tinfra`           | `tinfra`, `open`, `ref`, `template`, `TinfraError`, `CycleError`, `ResourceError`, `atOnce`                                                                                                                                                        | [`runtime`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/runtime)                               |
| `tinfra/resources` | `service`, `serviceWith`, `job`, `port`, `logs`, `container`, `external`, `compose`, `network`, `postgres`, `mysql`, `mongo`, `redis`, `valkey`, `dragonfly`                                                                                       | [`infrastructure`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/infrastructure)                 |
| `tinfra/engines`   | `docker`, `testcontainers`, `playwright`, `puppeteer`                                                                                                                                                                                              | [`infrastructure/engines`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/infrastructure/engines) |
| `tinfra/protocols` | `http`, `grpc`, `web.launch`, `isRow`, `HttpStatusError`, `GrpcStatusError`, `StreamCallError`                                                                                                                                                     | [`protocols`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/protocols)                           |
| `tinfra/codegen`   | `importOpenApi`, `importDescriptorSet`, `importers`, `generateClient`, `generateClients`, `generateOpenApi`, `artifacts`, `mergeContracts`, `resolveWebDiscovery`, `SourceError`                                                                   | [`artifacts`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/artifacts)                           |
| `tinfra/project`   | `inspect`, `validate`, `write`, `manifest`, `workspace`, `infra`, `components`, `cache`, `addProject`, `testProjects`, `generateProjects`, `introspectProject`, `doctorProjects`, `checkProjects`, `cleanProjects`, `ProjectError`                 | [`project`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/project)                               |
| `tinfra/adapters`  | `defineContainerResource`, `defineComponent`, `defineComponentResource`, `defineSourceAdapter`, `defineRelationalDriver`, `defineKeyValueDriver`, `drivers`, `sourceAdapters`, `componentSources`, `contracts`, `digests`, `conformance`, `handle` | [`runtime`](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/runtime)                               |

If you're implementing an adapter, use the report of `tinfra/adapters` to look up driver types and conformance suites. The source links above identify the implementation directories, not additional import paths.

## Errors

Import `TinfraError` from `tinfra`. In a `catch` block, `TinfraError.is(error)` recognizes `TinfraError` and its subclasses, even if another installed copy created the error. Use `error.code` to identify the failure instead of matching the message.

`TinfraError.diagnose(value)` describes any thrown value as a `Diagnostic`: plain data, limited in size, that you can send to another process. It has the code of a Tinfra error, the finding of a failed check and the diagnostics of the causes, but no message and no stack.

To read fields specific to an error, use the guard on its class. For example, `GrpcStatusError` from `tinfra/protocols` has the code `'grpc_status'`. After `GrpcStatusError.is(error)`, `error.status.code` gives you the numeric gRPC status. For `HttpValidationError`, `error.issues` lists the problems the schema reported, with a path when available.

For usage examples, see the guides to [resources](/guides/resources), [HTTP](/guides/http-contracts), [network failures](/guides/network-failures) and [concurrent operations](/guides/concurrent-operations). The [CLI reference](/reference/cli) lists the commands for running project operations from a terminal.
