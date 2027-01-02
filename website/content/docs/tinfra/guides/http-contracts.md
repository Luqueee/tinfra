---
title: Test an HTTP service
description: Send raw requests, check responses against a TypeScript contract, or build a client from an OpenAPI 3.1 document.
group: Guides
order: 30
---

Start a service from your project, describe its operations once and call them with typed inputs and validated responses. You can write that contract by hand, generate it from OpenAPI or source code, or send raw requests without one.

## Before you start

You need Node.js 24. No Docker. In an empty directory:

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra @tinfra/cli vitest@5 zod
```

Install `@tinfra/cli` in the project so that [Vitest runs](/guides/troubleshooting#cannot-find-package-vitest) can find your `vitest`.

## Make a first typed call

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
  const answer = () => {
    res.setHeader('content-type', 'application/json');
    res.statusCode = name === undefined ? 404 : 200;
    res.end(JSON.stringify(name === undefined ? { message: 'User not found' } : { id, name }));
  };
  // `/users/slow` answers late, to try a timeout.
  setTimeout(answer, id === 'slow' ? 1000 : 0);
});

server.listen(Number(process.env.PORT ?? 0), '127.0.0.1', () => {
  const address = server.address();
  if (address !== null && typeof address === 'object')
    console.log(`TINFRA_READY http://127.0.0.1:${address.port}`);
});
```

The project declares how to start the service and what its operations look like. The contract lists each operation's method, path and inputs, and the body allowed for each status. The schemas can come from any Standard Schema validator, such as Zod:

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

`http.bind` needs an endpoint that speaks HTTP, so the service declares `url` as one. A test that destructures `api` receives a typed `api.client` with one object per operation. `call` returns the body of a successful response and throws otherwise:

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
```

```sh title="Terminal"
npx tinfra test users.test.ts
```

```text title="Output"
[start] Starting resources
[success] Ready: resources start when a test asks for them
…
 Test Files  1 passed (1)
      Tests  1 passed (1)
```

A response that breaks the contract fails with `HttpValidationError: HTTP response did not match its declared schema`. Decide which side is wrong, then fix the service or the schema. The contract checks the shape of the exchange, not whether the values are correct: if a bug returned Ada for every ID, only an assertion on the values could catch it.

## Choose how to get a client

Every typed operation below works the same however the client was made.

### Write the contract by hand

That is what the project above does. Outside a project, give the same contract to `http.client` with the address of a server you started yourself: `http.client({ baseUrl: 'http://127.0.0.1:3000', contract })`. Tinfra neither starts nor stops that server. `http.merge(first, second)` joins two contracts and rejects an operation name that appears in both.

### Generate it from OpenAPI or source code

If the service already has an OpenAPI 3.1 document in the supported subset, you don't need to write the contract. Name the document as the binding's `source` and let Tinfra generate it. A `source` can also be your service's [source code](/guides/generation#generate-from-code). Save this document next to the server:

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

In `tinfra.config.ts`, replace the hand-written schemas and `{ client: http.bind(contract) }` with the source and `http.bindGenerated()`:

```ts title="tinfra.config.ts" {12,15}
import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { http } from 'tinfra/protocols';
import { service } from 'tinfra/resources';

export default tinfra.bind(
  'api',
  service({
    command: [process.execPath, fileURLToPath(new URL('./server.ts', import.meta.url))],
    ready: { type: 'http', path: '/health', timeoutMs: 5000 },
    endpoints: { url: { protocol: 'http' } },
  }),
  {
    client: http.bindGenerated(),
    source: { kind: 'openapi', files: ['openapi.yaml'] },
  },
);
```

```sh title="Terminal"
npx tinfra generate api
```

```text title="Output"
[success] Generated .tinfra/contracts/api.d.mts, .tinfra/contracts/api.mjs
[success] Generated .tinfra/project.d.mts, .tinfra/project.mjs
```

The configuration never imports a generated file, and keeping `source` lets `generate --check` report drift.

A generated client works like the client of a hand-written contract. `result` resolves for every status the document declares, including failures such as 404, so assert on `status`. An undeclared status or an invalid body rejects the call. Import `project` from the generated `.tinfra/project.mjs`: it is your project with the generated client typed, as [Generate a contract](/guides/generation#use-the-generated-client) explains:

```ts title="generated.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import { project } from './.tinfra/project.mjs';

const test = project.test(vitest);

test('the generated client reads a user', async ({ api }) => {
  const ada = await api.client.getUser.call({ path: { id: 'ada' } });
  expect(ada).toEqual({ id: 'ada', name: 'Ada Lovelace' });

  const nobody = await api.client.getUser.result({ path: { id: 'nobody' } });
  expect(nobody.status).toBe(404);
});
```

```sh title="Terminal"
npx tinfra test generated.test.ts
```

Expect one passing test. In CI, `npx tinfra generate api --check` fails when the generated file no longer matches `openapi.yaml`; regenerate and review the diff. It does not check that the service follows the document, which is what running the tests does for the operations they call. For several documents, unsupported fields or generation from code, see [Generate a contract](/guides/generation#import-an-openapi-or-protobuf-file).

### Send raw requests with `http.transport`

The rest of this page uses the hand-written configuration again. To send what the contract does not allow, such as a route it does not list or a body that is not valid JSON, take the raw interface of the same client. It keeps the base URL, configured credentials and cancellation, and returns the Fetch `Response` without validating it:

```ts title="raw.test.ts"
import { expect } from 'vitest';
import { http } from 'tinfra/protocols';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('the service is healthy', async ({ api }) => {
  const response = await http.transport(api.client).get('/health');
  expect(response.status).toBe(200);
});
```

`request(path, init)` takes any method, headers and body. Without a contract at all, `http.client({ baseUrl })` is that same raw client:

```ts title="health.test.ts"
import { expect, test } from 'vitest';
import { http } from 'tinfra/protocols';

const client = http.client({ baseUrl: 'http://127.0.0.1:3000' });

test('the running service is healthy', async () => {
  const response = await client.get('/health');
  expect(response.status).toBe(200);
});
```

This one needs the server running: start it with `PORT=3000 node server.ts` in one terminal and run `npx vitest run health.test.ts` in another. If nothing is listening, the test fails with `TypeError: fetch failed` and `connect ECONNREFUSED 127.0.0.1:3000`.

## Assert on a declared failure

Use `result` when a failure status is what you are testing. It resolves for every status the contract declares, and `expectStatus` returns that branch with its own `data` type, or throws naming both statuses:

```ts title="failures.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('reports an unknown user', async ({ api }) => {
  const result = await api.client.getUser.result({ path: { id: 'nobody' } });
  expect(result.expectStatus(404).data.message).toBe('User not found');
});
```

Change `'nobody'` to `'ada'` and the test fails on `expectStatus(404)`, because the response fits the contract but is wrong for this test. A status the contract does not declare rejects both `call` and `result`.

## Inspect an exchange

Use `exchange` to see what happened without an error for an unexpected response. It returns the `response`, its `body` text, `requestValidation` and `responseValidation`. It is also the only way to send input that your own schemas reject, to test how the service refuses it:

```ts title="exchange.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('the service refuses a number as an ID', async ({ api }) => {
  const exchange = await api.client.getUser.exchange(
    { path: { id: 42 } },
    { validateRequest: false },
  );
  expect(exchange.requestValidation).toBe('skipped');
  expect(exchange.response.status).toBe(404);
  expect(exchange.responseValidation.ok).toBe(true);
});
```

`validateRequest: false` skips only your request schemas. A path segment or number that can't be sent safely is still rejected, and `call` and `result` don't accept the option.

## Time out and cancel a request

`call`, `result`, `exchange`, `get` and `request` accept `timeoutMs` and `signal`. Add this to `failures.test.ts`:

```ts title="failures.test.ts"
test('gives up on a slow answer', async ({ api }) => {
  await expect(
    api.client.getUser.call({ path: { id: 'slow' } }, { timeoutMs: 100 }),
  ).rejects.toThrow('transport timeout');
});

test('stops a request the test cancels', async ({ api }) => {
  const controller = new AbortController();
  const pending = api.client.getUser.call({ path: { id: 'slow' } }, { signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toHaveProperty('name', 'AbortError');
});
```

Tinfra sends each request at most once and does not retry it. A request still pending when its test ends is cancelled; cancelling it does not undo work the server already started.

Next: [A PostgreSQL database per test](/examples/isolated-postgres).
