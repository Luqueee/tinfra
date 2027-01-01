---
title: Generate a contract
seoTitle: 'Generate a typed client from source, OpenAPI or protobuf | Tinfra'
description: Generate a typed client from a service's source or from an OpenAPI or protobuf file, and check it for drift.
group: Guides
order: 90
---

Generate a contract when you don't want to [write one by hand](/guides/http-contracts#declare-a-contract). A binding's `source` tells Tinfra where to read it from, and the result is a file in your project that you review and commit. This page starts from an Express handler. Generation reads the source code, so the service does not have to be running; your tests are what exercise the running service.

## Before you start

You need Node.js 24. No Docker. In an empty directory:

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra @tinfra/cli vitest@5
npm install express
npm install --save-dev @types/express
```

## Declare the source

The Express source reads one operation. Its handler must return `res.json(…)` or `res.status(…).json(…)` with an object literal. Generation stops on an array, or on a value that Tinfra cannot prove from the code, rather than guess.

```ts title="server.ts"
import express from 'express';

const app = express();

app.get('/items', (_req, res) => {
  return res.json({ id: '1', name: 'Keyboard' });
});

const server = app.listen(Number(process.env.PORT), '127.0.0.1');
export { server };
```

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';

export default tinfra.bind(
  'api',
  service({
    command: ['node', 'server.ts'],
    listen: { env: 'PORT' },
    ready: { type: 'tcp' },
  }),
  {
    source: {
      kind: 'express',
      root: '.',
      entry: 'server.ts',
      operation: { id: 'list', method: 'GET', path: '/items' },
    },
    openapi: 'docs/api.json',
  },
);
```

`method` defaults to `POST`, so set it for a `GET` route; otherwise generation fails with `Expected one mounted POST /items, found 0`. `openapi` is optional and only works with a `source`.

## Generate the files

```sh title="Terminal"
npx tinfra generate api
```

```text title="Output"
[success] Generated .tinfra/contracts/api.d.mts, .tinfra/contracts/api.mjs, docs/api.json
[success] Generated .tinfra/project.d.mts, .tinfra/project.mjs
```

Review both files, then commit them. Don't commit `.tinfra/*/source-*.json`, which are discovery caches. Tinfra does not overwrite a handwritten file at these paths.

## Use the generated client

You write the configuration once, before or after generating: it never imports a generated file. `client: http.bindGenerated()` loads `.tinfra/contracts/api.mjs` when the service is ready, and `endpoints` says which protocol the client speaks:

```ts title="tinfra.config.ts" {2,9,12}
import { tinfra } from 'tinfra';
import { http } from 'tinfra/protocols';
import { service } from 'tinfra/resources';

export default tinfra.bind(
  'api',
  service({
    command: ['node', 'server.ts'],
    listen: { env: 'PORT' },
    endpoints: { url: { protocol: 'http' } },
    ready: { type: 'tcp' },
  }),
  {
    client: http.bindGenerated(),
    source: {
      kind: 'express',
      root: '.',
      entry: 'server.ts',
      operation: { id: 'list', method: 'GET', path: '/items' },
    },
    openapi: 'docs/api.json',
  },
);
```

A generated client works like the client of a [handwritten contract](/guides/http-contracts): one operation per operation ID, with `call`, `result` and `exchange`.

Tests import `project` from `.tinfra/project.mjs`. `tinfra generate` writes it next to the contracts: it is your project from `tinfra.config.ts`, with each generated client typed. Editors complete the operations after the first generation and pick up changes after the next one:

```ts title="items.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import { project } from './.tinfra/project.mjs';

const test = project.test(vitest);

test('returns the item', async ({ api }) => {
  expect(await api.client.list.call()).toEqual({ id: '1', name: 'Keyboard' });
});
```

A binding whose `contracts/` module is missing or was edited by hand stays untyped until you generate it again; the other bindings keep their types. A client that you bind with `http.bind(contract)` keeps its own type. Only projects with an HTTP source binding get a view; elsewhere, import `tinfra.config.ts` as usual.

```sh title="Terminal"
npx tinfra test
```

```text title="Output"
[start] Starting resources
[success] Ready: resources start when a test asks for them
…
 Test Files  1 passed (1)
      Tests  1 passed (1)
```

## Check for drift

`--check` compares the files on disk with what the source produces now and writes nothing. Run it in CI to catch a source change that was not regenerated. It does not start the service or send it a request.

```sh title="Terminal"
npx tinfra generate api --check
```

```text title="Output"
[success] Up to date: api
[success] Up to date: project view
```

Add a property such as `stock: 3` to the response in `server.ts` and it exits with status 1:

```text title="Output"
[error] Generated files are out of date: .tinfra/contracts/api.d.mts, .tinfra/contracts/api.mjs, docs/api.json, .tinfra/project.d.mts. Run tinfra generate.
```

`tinfra test` also checks local generated files before it starts anything. When a check fails, run `npx tinfra generate api` and review the diff before you commit it. `tinfra test --generate` generates first and then runs the tests. An offline check does not certify observed web evidence.

## Optional: change where files go

`Object.assign(project, { output: 'generated' })` sets an output root for the whole project. `--output` overrides it for `generate`, for checks and for clients under `tinfra test`, while sessions that you open from code use the project setting. With neither, each generator keeps its default path; the contracts go to `.tinfra/contracts/`. `tinfra generate` also runs the generators of local resources and importers, such as [Compose](/reference/cli#compose). Database schemas are written by [`tinfra introspect`](/reference/cli#introspect), which uses the project setting too.

## Change an HTTP contract before it is written

`transform`, next to `source`, changes the imported contract before anything is written from it, for
example to leave an operation out:

```ts
source: { kind: 'openapi', files: ['api/openapi.yaml'] },
transform: (contract) => ({
  ...contract,
  operations: contract.operations.filter((operation) => !operation.path.startsWith('/internal/')),
}),
```

`generate` and `--check` apply it the same way. The result is validated like an import, so a repeated
operation ID or a reference to a schema that is not there fails and writes nothing. It must keep
`contract.sources`, which records where the contract came from. It works with HTTP sources, not with
gRPC or web ones.

## Import an OpenAPI or protobuf file

An existing document can also be a source, without any script of your own. For OpenAPI 3.1:

```ts
source: { kind: 'openapi', files: ['api/openapi.yaml'] }
```

`tinfra generate` writes `.tinfra/contracts/<binding>.mjs` and its types, `<binding>.d.mts`. [Build a client from OpenAPI](/guides/http-contracts#build-a-client-from-openapi) shows the whole run. Several `files` are merged into one contract, and `roots` limits what `$ref` may read. The importer rejects some features; `ignore: ['security', 'headers', 'extensions']` sets them aside instead, so the generated contract does not cover them.

For gRPC, the source is a compiled descriptor set, not a `.proto` file, so you rebuild the set when the `.proto` file changes. In the project from [Call a gRPC method](/guides/rpc), with its `server.js`, add the CLI and a runner, then build the set:

```sh title="Terminal"
npm install -D @tinfra/cli vitest@5
npx buf build proto --as-file-descriptor-set -o proto/service.binpb
```

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';

export default tinfra.bind(
  'api',
  service({
    command: ['node', 'server.js'],
    listen: { env: 'PORT' },
    ready: { type: 'tcp' },
  }),
  { source: { kind: 'descriptor', path: 'proto/service.binpb' } },
);
```

```sh title="Terminal"
npx tinfra generate api
```

The generated modules import `@bufbuild/protobuf` from your project, so it has to be a dependency of your own, next to `@grpc/grpc-js`, also with pnpm, which does not expose the dependencies of `tinfra`. Use the release that Tinfra uses, as [Call a gRPC method](/guides/rpc#before-you-start) installs it.

This writes the message modules of the set and an `index.js` that exports them under `.tinfra/api`, all of it JavaScript with type declarations, and `.tinfra/project.mjs`. As for HTTP, the configuration imports none of it. Bind the client of one service with `grpc.bindGenerated`, and declare with `endpoints` that the output `url` speaks gRPC:

```ts title="tinfra.config.ts" {2,12,14}
import { tinfra } from 'tinfra';
import { grpc } from 'tinfra/protocols';
import { service } from 'tinfra/resources';

export default tinfra.bind(
  'api',
  service({
    command: ['node', 'server.js'],
    listen: { env: 'PORT' },
    ready: { type: 'tcp' },
    endpoints: { url: { protocol: 'grpc' } },
  }),
  {
    client: grpc.bindGenerated({
      service: 'example.v1.ExampleService',
      security: { kind: 'insecure' },
    }),
    source: { kind: 'descriptor', path: 'proto/service.binpb' },
  },
);
```

```ts title="grpc.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import { project } from './.tinfra/project.mjs';

project.test(vitest)('gets an item', async ({ api }) => {
  const item = await api.client.get.call({ id: '123' });
  expect(item.name).toBe('Ana');
});
```

```sh title="Terminal"
npx tinfra test grpc.test.ts
```

Methods appear by their local name: unary ones have `call` and `result`, streaming ones have `open`. To generate only some methods, list them in the source, as in `methods: ['example.v1.ExampleService.Get']`. If a reference does not resolve, build the set with its imports included.

### Generate from code

Outside a project, these functions of `tinfra/codegen` do the same work:

| Function                                               | Does                                               |
| ------------------------------------------------------ | -------------------------------------------------- |
| `importOpenApi(path, { roots })`                       | Reads OpenAPI into a portable contract             |
| `generateClient(httpContract)`                         | Plans a standalone HTTP client                     |
| `generateOpenApi(httpContract, title)`                 | Produces an OpenAPI document                       |
| `importDescriptorSet(path, { roots, methods })`        | Reads a descriptor set into an RPC contract        |
| `generateClients(rpcContract, descriptorBytes)`        | Plans gRPC clients from the same descriptor bytes  |
| `artifacts.plan`, `artifacts.write`, `artifacts.check` | Plan, write or check a plan against a directory    |
| `artifacts.writeNew`                                   | Writes only into a destination that does not exist |

`importOpenApi` reads OpenAPI documents only. For a `.tsp` file, declare a `{ kind: 'typespec', entry }` source instead.

A plan lists the files and who owns them. `generateClient` and `generateClients` return one, ready to write:

```ts title="write-client.ts"
import { artifacts, generateClient, importOpenApi } from 'tinfra/codegen';

const contract = await importOpenApi('openapi.json', { roots: ['.'] });
await artifacts.write(await generateClient(contract), 'generated');
```

`generateProjects`, `checkProjects`, `testProjects` and `cleanProjects`, from `tinfra/project`, run the project workflows from code and return results instead of setting the exit code.

## Other sources

- A failed import can mean a file outside `roots`, an unresolved reference or an unsupported schema. Read the importer's message and fix the cause; don't treat a partial contract as a complete one.
- You can add a source kind with `defineSourceAdapter` and pass it in the project's `adapters` array. The adapter validates input, discovers a contract and fingerprints dependencies; returning `undefined` from the fingerprint disables caching. Built-in kinds cannot be overridden. Run the checks of `conformance.source`, from `tinfra/adapters`, as tests of your adapter.
- For Gin and Fiber, Tinfra runs a bundled WebAssembly analyzer locally, so you don't need a separate analyzer package. You do need Go 1.25 or newer to load the packages on a cache miss. If you set `analyzer`, Tinfra runs that executable instead.
- For web pages, `tinfra discover-web` reports route evidence without changing a contract. Neither static nor observed evidence becomes a declared expectation on its own; see [browser testing](/guides/browser) for review and observation.
