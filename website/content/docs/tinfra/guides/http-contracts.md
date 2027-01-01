---
title: Test an HTTP service
description: Send raw requests, check responses against a TypeScript contract, or build a client from an OpenAPI 3.1 document.
group: Guides
order: 30
---

Use a raw request when asserting on the status and body is enough. Add a contract when you want typed operations and want each response validated while the test runs. You can write the contract by hand, import it from OpenAPI, or derive it from your service's source code as described in [Generate a contract](/guides/generation).

## Before you start

You need Node.js 24. No Docker. In an empty directory:

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra @tinfra/cli vitest@5 zod
```

Install `@tinfra/cli` in the project so that [Vitest runs](/guides/troubleshooting#cannot-find-package-vitest) can find your `vitest`.

Save the following users service. It listens on the port in `PORT`, or on a free one, and prints `TINFRA_READY` with its address. When the service is declared without a `port` setting, that line is how Tinfra learns where it is listening:

```ts title="server.ts"
import { createServer } from 'node:http';

const users: Record<string, string> = { ada: 'Ada Lovelace' };

const server = createServer((req, res) => {
  if (req.url === '/health') {
    res.end('ok');
    return;
  }
  const id = req.url?.split('/')[2] ?? '';
  const name = users[id];
  res.setHeader('content-type', 'application/json');
  res.statusCode = name === undefined ? 404 : 200;
  res.end(JSON.stringify(name === undefined ? { message: 'User not found' } : { id, name }));
});

server.listen(Number(process.env.PORT ?? 0), '127.0.0.1', () => {
  const address = server.address();
  if (address !== null && typeof address === 'object')
    console.log(`TINFRA_READY http://127.0.0.1:${address.port}`);
});
```

## Send a raw request

`http.client` needs only the address of a running server, without a project or a contract. You own that server: Tinfra neither starts nor stops it.

```ts title="health.test.ts"
import { expect, test } from 'vitest';
import { http } from 'tinfra/protocols';

const client = http.client({ baseUrl: 'http://127.0.0.1:3000' });

test('the service is healthy', async () => {
  const response = await client.get('/health');
  expect(response.status).toBe(200);
});
```

Start the service in one terminal with `PORT=3000 node server.ts`, then run the test in another:

```sh title="Terminal"
npx vitest run health.test.ts
```

```text title="Output"
 Test Files  1 passed (1)
      Tests  1 passed (1)
```

If nothing is listening on the port, the test fails with `TypeError: fetch failed` and `connect ECONNREFUSED 127.0.0.1:3000`; start the server and run the test again. A clean CI worker has no server running, so for CI declare the service in a project, as shown below. Stop the server you started when you are done.

## Declare a contract

The contract lists each operation's method, path and inputs, and the body allowed for each status. The schemas can come from any Standard Schema validator, such as Zod. You maintain this contract; the project binds it to a service that Tinfra starts and stops:

```ts title="tinfra.config.ts"
import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';
import { http } from 'tinfra/protocols';
import { z } from 'zod';

const user = z.object({ id: z.string(), name: z.string() });
const failure = z.object({ message: z.string() });

const contract = http.define({
  getUser: {
    method: 'GET',
    path: '/users/{id}',
    input: { path: z.object({ id: z.string() }) },
    responses: { 200: user, 404: failure },
  },
});

export default tinfra.bind(
  'api',
  service({
    command: [process.execPath, fileURLToPath(new URL('./server.ts', import.meta.url))],
    ready: { type: 'http', path: '/health', timeoutMs: 5000 },
    endpoints: { url: { protocol: 'http' } },
  }),
  { client: http.bind(contract) },
);
```

`http.bind` needs an endpoint that speaks HTTP, so the service declares `url` as one. A test that destructures `api` receives a typed `api.client` with one object per operation. Use `call` when the request should succeed: it returns the body of a successful response and throws otherwise. Use `result` when a declared failure is what you are testing, because it returns that failure as data:

```ts title="users.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('returns a user that exists', async ({ api }) => {
  expect(await api.client.getUser.call({ path: { id: 'ada' } })).toEqual({
    id: 'ada',
    name: 'Ada Lovelace',
  });
});

test('exposes a declared failure as data', async ({ api }) => {
  const result = await api.client.getUser.result({ path: { id: 'nobody' } });
  expect(result.ok).toBe(false);
  expect(result.status).toBe(404);
});
```

```sh title="Terminal"
npx tinfra test users.test.ts
```

```text title="Output"
[start] Starting resources
[success] Ready: resources start when a test asks for them
…
 Test Files  1 passed (1)
      Tests  2 passed (2)
```

Change `'nobody'` to `'ada'` and the second test fails on `expect(result.ok).toBe(false)`, because the response fits the contract but is wrong for this test. The contract checks the shape of the exchange, not whether the values are correct: if a bug returned Ada for every ID, only an assertion on the values could catch it.

A response that breaks the contract fails with `HttpValidationError: HTTP response did not match its declared schema`. Decide which side is wrong, then fix the service or the schema. A passing type check does not tell you how the running service behaves.

## Build a client from OpenAPI

If the service already has an OpenAPI 3.1 document in the supported subset, you don't need to write the contract by hand. Name the document as the binding's `source` and let Tinfra generate it. Save this document next to the server:

```yaml title="openapi.yaml"
openapi: 3.1.0
info:
  title: Users API
  version: 1.0.0
paths:
  /users/{id}:
    get:
      operationId: getUser
      parameters:
        - name: id
          in: path
          required: true
          schema: { type: string }
      responses:
        '200':
          description: A user
          content:
            application/json:
              schema:
                type: object
                required: [id, name]
                properties:
                  id: { type: string }
                  name: { type: string }
        '404':
          description: User not found
          content:
            application/json:
              schema:
                type: object
                required: [message]
                properties:
                  message: { type: string }
```

In `tinfra.config.ts`, replace the hand-written schemas and `{ client: http.bind(contract) }` with the source:

```ts title="tinfra.config.ts"
import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';

export default tinfra.bind(
  'api',
  service({
    command: [process.execPath, fileURLToPath(new URL('./server.ts', import.meta.url))],
    ready: { type: 'http', path: '/health', timeoutMs: 5000 },
  }),
  { source: { kind: 'openapi', files: ['openapi.yaml'] } },
);
```

```sh title="Terminal"
npx tinfra generate api
```

```text title="Output"
[success] Generated .tinfra/api/contract.ts
```

Generation only writes the file; the tests use it once you import it. Add the generated contract to the binding, and keep `source` so that `generate --check` can report drift:

```ts title="tinfra.config.ts" {3,12}
import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';
import { contract } from './.tinfra/api/contract';

export default tinfra.bind(
  'api',
  service({
    command: [process.execPath, fileURLToPath(new URL('./server.ts', import.meta.url))],
    ready: { type: 'http', path: '/health', timeoutMs: 5000 },
  }),
  {
    contract,
    source: { kind: 'openapi', files: ['openapi.yaml'] },
  },
);
```

A generated client has one method per `operationId`. It resolves for every status the document declares, including failures such as 404, so assert on `status`. An undeclared status or an invalid body rejects the call.

```ts title="generated.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('the generated client reads a user', async ({ api }) => {
  const ada = await api.client.getUser({ path: { id: 'ada' } });
  expect(ada.data).toEqual({ id: 'ada', name: 'Ada Lovelace' });

  const nobody = await api.client.getUser({ path: { id: 'nobody' } });
  expect(nobody.status).toBe(404);
});
```

```sh title="Terminal"
npx tinfra test generated.test.ts
```

Expect one passing test. The earlier `users.test.ts` calls `call` and `result`, which exist on the client of a hand-written contract but not on a generated one. In CI, `npx tinfra generate api --check` fails when the generated file no longer matches `openapi.yaml`; regenerate and review the diff. It does not check that the service follows the document, which is what running the tests does for the operations they call. For several documents, unsupported fields or generation from code, see [Generate a contract](/guides/generation#import-an-openapi-or-protobuf-file).

Next: [A PostgreSQL database per test](/examples/isolated-postgres).
