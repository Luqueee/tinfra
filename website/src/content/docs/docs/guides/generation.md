---
title: Generate and check a contract
description: Generate typed contracts from service sources or imported formats, review artifacts and check them for drift with Tinfra.
---

Generate artifacts when you want a typed contract from a supported source rather than maintaining the same description by hand. A source tells Tinfra where to discover the contract; generation writes files derived from it. You can instead use a [manual contract or a raw HTTP client](/docs/guides/http-contracts/) without generation.

Review and commit the generated contract and OpenAPI document, but not `.tinfra/*/source-*.json` discovery caches. Tinfra refuses to replace handwritten files at generated contract and OpenAPI paths.

## Generate from a service source

Export a project from `tinfra.config.ts`. This source inspects an Express entry point and selects an operation; it does not depend on a running service to generate the contract.

```ts
import { tinfra, service } from 'tinfra';

export default tinfra.bind(
  'api',
  service({
    command: ['node', 'server.js'],
    ready: { type: 'http', path: '/health' },
  }),
  {
    source: {
      kind: 'express',
      root: '.',
      entry: 'server.ts',
      operation: { id: 'list', path: '/items' },
    },
    openapi: 'docs/api.json',
  },
);
```

```sh
tinfra generate api
tinfra generate api --check
tinfra test
```

Generation writes `.tinfra/api/contract.ts` and the requested OpenAPI document. Import the generated `contract` and pass it in the binding alongside `source` to provide a typed client to tests. The test still decides what behavior to assert.

`--check` reports missing or stale outputs without writing; if it fails, regenerate and review the changes before committing them. `tinfra test` checks local generated artifacts before acquiring resources, while `tinfra test --generate` runs the project plan first. OpenAPI output requires a source. The [HTTP example](https://github.com/Luqueee/tinfra/tree/main/examples/http) shows a manually declared contract as an alternative; [Go checkout](https://github.com/Luqueee/tinfra/tree/main/examples/go-checkout) demonstrates a source-backed service.

`tinfra generate [name] [--type web] [--output <path>] [--check]` also plans configured local resource and importer generators, including Compose. Set a project-wide output root with `Object.assign(project, { output: 'generated' })`; `--output` overrides it for generation, checks and clients under `tinfra test`. Direct sessions use the project setting. With neither setting, existing generator paths remain unchanged. `tinfra compose <name> <file>... [--output <path>] [--check]` generates a Compose outline without loading the project or starting containers. Database introspection is separate and explicit: `tinfra introspect <name> [--check]` is not part of offline project generation.

## Import existing formats

`tinfra` imports OpenAPI and compiled protobuf descriptor sets into portable contracts. Roots bound the files the import may read; provide directories appropriate to your project. RPC `methods` optionally selects method names.

An OpenAPI source file may also be a TypeSpec `.tsp` file. It is compiled with the `@typespec/compiler` and `@typespec/openapi3` installed in your project, which runs the libraries it imports; see the [package guide](https://github.com/Luqueee/tinfra/tree/main/packages/tinfra#readme) for its limits.

```ts
import { importDescriptorSet, importOpenApi } from 'tinfra';

const httpContract = await importOpenApi('./api/openapi.json', { roots: ['./api'] });
const rpcContract = await importDescriptorSet('./proto/service.pb', {
  roots: ['./proto'],
  // methods: ['example.v1.Example.Get'],
});
```

`service.pb` is a compiled descriptor set, not a `.proto` source file. Include its imported descriptors when producing it. If an import cannot resolve a reference, check both the descriptor contents and the permitted roots.

For standalone generation, `tinfra` exposes `generateClient(httpContract)`, `generateOpenApi(httpContract, title)`, and `generateClients(rpcContract, descriptorBytes)`. The last takes the bytes of the same descriptor set. `generateClients` binds unary, server-, client- and bidirectional-streaming methods and returns an artifact plan; `writeArtifacts(plan, directory)` writes it and `checkArtifacts(plan, directory)` returns drift without writing. `planArtifacts` plans paths and validates ownership by default; `writeNewArtifacts` only publishes into a destination that does not exist. Keep generated files under ownership management rather than editing them by hand.

For web models, declare a JSON web source or use consent-based browser observation. `tinfra discover-web` reports static route evidence without changing a contract; see [browser testing](/docs/guides/browser/) for the review and observation workflow. Static and observed evidence does not automatically become a declared expectation.

## Troubleshooting and extensions

- A failed check means an output is missing or differs. Regenerate locally, review the changes and commit the intended artifacts; do not silently overwrite handwritten or edited files.
- An import failure can indicate an input outside the allowed roots, an unresolved reference or an unsupported schema. Check the source and importer diagnostics rather than treating a partial contract as complete.
- A source adapter can be supplied through the project's `adapters` array using `defineSourceAdapter` from `tinfra`. It validates input, discovers a contract and fingerprints dependencies; returning `undefined` from fingerprinting disables caching. Built-in kinds cannot be overridden. Fiber and Gin discovery on a cache miss requires Go 1.25, including with a prebuilt helper.
- Programmatic project workflows are available from `tinfra` as `generateProjects`, `checkProjects`, `testProjects` and `cleanProjects`; they return results rather than setting the process exit code.
