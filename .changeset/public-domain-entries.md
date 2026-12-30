---
'tinfra': minor
'@tinfra/cli': minor
'@tinfra/kit': minor
'@tinfra/workspaces': minor
---

Breaking: `tinfra` is now split into one entry per domain. Update your imports; the old names are gone, with no aliases.

| Import from        | Before (all from `tinfra`)                                                                             | After                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `tinfra`           | `tinfra`, `ref`, `template`, errors                                                                    | the same                                                                                                                     |
| `tinfra/resources` | `postgres`, `service`, `container`, `compose`, ...                                                     | the same names                                                                                                               |
| `tinfra/engines`   | `docker`, `testcontainers`, `playwright`, `puppeteer`                                                  | the same names                                                                                                               |
| `tinfra/protocols` | `http`, `grpc`, `launchWebClient`                                                                      | `http`, `grpc`, `web.launch`                                                                                                 |
| `tinfra/codegen`   | `planArtifacts`, `checkArtifacts`, `writeArtifacts`, `writeNewArtifacts`, `expressSourceImporter`, ... | `artifacts.plan/check/write/writeNew`, `importers.express/fastify/fiber/gin`                                                 |
| `tinfra/adapters`  | `postgresDriver`, `runContainerConformance`, `expressSourceAdapter`, `npmRegistry`, `treeDigest`, ...  | `drivers.postgres`, `conformance.container`, `sourceAdapters.express`, `componentSources.npm`, `digests.tree`, `contracts.*` |
| `tinfra/project`   | `projectPlan`, `renderInfra`, `loadComponents`, ...                                                    | `manifest.plan`, `infra.render`, `components.load`                                                                           |

Also:

- `KitError` is now `ProjectError`.
- `ExpressSourceError`, `FastifySourceError`, `FiberSourceError` and `GinSourceError` are now one `SourceError`; `kind` says which framework, `code` is unchanged.
- `writeGenerated` and `checkGenerated` are gone: use `artifacts.write` and `artifacts.check`.
- To add your own source kind, write `declare module 'tinfra/codegen'` (no longer `declare module 'tinfra'`).
- `@tinfra/kit` no longer re-exports the authoring names of `tinfra`: import them from `tinfra`.
