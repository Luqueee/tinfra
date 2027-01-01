---
tinfra: minor
---

A binding with an HTTP source can change the imported contract with `transform`, applied the same way by `generate` and `--check`. `conformance.source` in `tinfra/adapters` checks a custom source adapter. A generation error now says why the contract was refused.

`importOpenApi` no longer accepts `.tsp` files: declare a `{ kind: 'typespec', entry }` source instead.

A failed OpenAPI or TypeSpec source now throws `SourceError` (`openapi_import_failed`,
`typespec_import_failed`) with the same message. OpenAPI, Express and Fastify sources now stop when
their signal is already aborted.
