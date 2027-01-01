---
'tinfra': minor
'@tinfra/kit': minor
'@tinfra/cli': minor
---

One configuration now generates, checks and tests without being edited in between.

`tinfra generate` writes the contract of a source binding as `.tinfra/contracts/<binding>.mjs` with its types in `<binding>.d.mts`, instead of `.tinfra/<binding>/contract.ts`. The binding name includes the prefix of an included project. Delete the old `contract.ts` files.

Bind the client with `client: http.bindGenerated()` and declare how the service is spoken to, for example `endpoints: { url: { protocol: 'http' } }`. Do not import generated files in `tinfra.config.ts`. In tests, type the client with `api.client as HttpClient<typeof contract>`, importing the type of `contract` from the generated module.

The generated module needs only `tinfra`: it validates with `http.jsonSchemas`.

Removed: the `contract` and `credentials` options of `bind` (use `http.bind`, or `http.bindGenerated({ credentials })`), and `generated`, `Generated`, `ManifestService` and `ManifestOperation`. `generateServiceContract` of `tinfra/codegen` now returns `{ module, declarations }`.

Fixed: `--output` was ignored when a test loaded the client of a binding from an included project.

Fixed: `bind` now refuses at compile time a resource without an endpoint that an inline `http.bind(contract)` or `http.bindGenerated()` can use, as it already did at run time.
