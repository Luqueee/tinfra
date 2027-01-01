---
'tinfra': minor
'@tinfra/cli': minor
'@tinfra/kit': minor
'@tinfra/workspaces': minor
---

Breaking: `tinfra` is now split into one entry per domain. Update your imports; the old names are gone, with no aliases.

| Import from        | What it has now (before, all came from `tinfra`)                                                                                                                                                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tinfra`           | `tinfra`, `ref`, `template`, `TinfraError`, `ResourceError`, `CycleError`, `open`, and for now `atOnce` and `Fragile`                                                                                                                                                                                                                      |
| `tinfra/resources` | `postgres`, `service`, `container`, `compose`, ..., `ComposeError`                                                                                                                                                                                                                                                                         |
| `tinfra/engines`   | `docker`, `testcontainers`, `playwright`, `puppeteer`                                                                                                                                                                                                                                                                                      |
| `tinfra/protocols` | `http`, `grpc` and their errors; `launchWebClient` is `web.launch`                                                                                                                                                                                                                                                                         |
| `tinfra/codegen`   | `importOpenApi`, `generateClient`, ...; `artifacts.plan/check/write/writeNew` (were `planArtifacts`, ...), `importers.express/fastify/fiber/gin` (were `expressSourceImporter`, ...)                                                                                                                                                       |
| `tinfra/adapters`  | the authoring names (`defineComponent`, `defineContainerResource`, `defineSourceAdapter`, ...) and the groups `drivers.*` (`postgresDriver` is `drivers.postgres`), `conformance.*` (`runContainerConformance` is `conformance.container`), `sourceAdapters.*`, `componentSources.*` (`npmRegistry` is `.npm`), `contracts.*`, `digests.*` |
| `tinfra/project`   | the project workflows; `manifest.plan/ref/secret` (were `projectPlan`, `projectRef`, `secret`), `infra.plan/select/render/reapOrphans` (were `plan`, `select`, `renderInfra`, `reapOrphans`), `components.load/project` (were `loadComponents`, `projectComponents`)                                                                       |

`tinfra/vitest`, `tinfra/node-test` and `tinfra/bun-test` keep their functions.

Also:

- `KitError` is now `ProjectError`.
- `ExpressSourceError`, `FastifySourceError`, `FiberSourceError` and `GinSourceError` are now one `SourceError`; `kind` says which framework, `code` is unchanged.
- `generateClient` now returns the whole plan, ready to write. `writeGenerated`, `checkGenerated` and the type `GeneratedArtifacts` are gone:

  ```ts
  import { artifacts, generateClient, importOpenApi } from 'tinfra/codegen';

  const contract = await importOpenApi('openapi.json', { roots: ['.'] });
  await artifacts.write(await generateClient(contract), 'generated'); // or artifacts.check
  ```

- Some option and detail types are no longer exported. TypeScript still infers them.
- `tinfra/protocols` now exports `StreamCallError` and the stream types `ServerStream`, `ClientStream`, `BidiStream` and `StreamStatus`.
- With `declaration: true`, exporting what `grpc.unary`, `serverStream`, `clientStream` or `bidiStream` returns no longer fails with TS4094.
- To add your own source kind, write `declare module 'tinfra/codegen'` (no longer `declare module 'tinfra'`).
- `@tinfra/kit` no longer re-exports the component authoring names (`defineComponent`, `defineComponentResource`, `localFiles`, `npmRegistry`, ..., their conformance suites and types): import them from `tinfra/adapters`. Its `plan`, `ref`, `secret` are now `manifest.plan`, `manifest.ref`, `manifest.secret`, and `loadComponents`, `projectComponents` are `components.load`, `components.project`.
