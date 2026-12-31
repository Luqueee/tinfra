---
title: 'Test an existing REST API without changing its source'
description: 'Point tests at an API you already run, or let Tinfra start it on a free port and stop it afterwards.'
group: Recipes
order: 240
seoTitle: 'Test an existing REST API without modifying it | Tinfra'
---

If the API should run only for the duration of a test run, give Tinfra its start command and the environment variable it reads for its port. If you already have a running server, the test only needs its URL. Neither approach requires importing Tinfra into the application.

## Start it for the tests

This example uses Node.js 24 and a service in `api/` that listens on `PORT` when you run `npm start`. The test reads a product and checks its price in cents. You can adapt the route and expected result to your own service or use the following two files:

```json title="api/package.json"
{
  "private": true,
  "type": "module",
  "scripts": { "start": "node server.js" }
}
```

```js title="api/server.js"
import { createServer } from 'node:http';

createServer((request, response) => {
  if (request.url === '/products/42') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ id: 42, cents: 2500 }));
  } else {
    response.writeHead(404).end();
  }
}).listen(Number(process.env.PORT ?? 3000), '127.0.0.1');
```

Run these commands from the parent directory of `api/`, where `add` will write `tinfra.config.ts`. The first two commands initialize an empty test project. Skip them if you already have an ES module package.

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra @tinfra/cli vitest@5
npx tinfra add api
```

Check the proposed start command and port before accepting. The resulting binding exposes the server's address as `api.url`. Save the test alongside `tinfra.config.ts`:

```ts title="api.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('returns the price in cents', async ({ api }) => {
  const product = await fetch(`${api.url}/products/42`);
  expect(product.status).toBe(200);
  expect(await product.json()).toEqual({ id: 42, cents: 2500 });
});
```

```sh title="Terminal"
npx tinfra test api.test.ts
```

The test should pass. Change the expected price to `25` and rerun it. The API still returns 200, but the body assertion catches the difference between dollars and cents. Restore the original expectation afterward.

## Ports and lifecycle

With `listen: { env: 'PORT' }`, Tinfra puts a free port in `PORT` for each run. You can leave a development server on port 3000 while the tests start a separate instance. Tinfra stops the process group when the run ends, including after a failure.

If the program selects its own port, omit `listen` and have it print `TINFRA_READY http://127.0.0.1:<port>` to report the address. You can also configure a fixed `listen.port`, but the service won't start if another process already occupies it.

## Test one that already runs

When another process manages the server, skip `add` and run Vitest directly. The client below uses `API_URL` when set and otherwise connects to the sample server on port 3000.

```ts title="missing-product.test.ts"
import { expect, test } from 'vitest';
import { http } from 'tinfra/protocols';

const client = http.client({ baseUrl: process.env.API_URL ?? 'http://127.0.0.1:3000' });

test('returns 404 for an unknown product', async () => {
  const response = await client.get('/products/999');
  expect(response.status).toBe(404);
});
```

With the sample API, start it in another terminal with `node api/server.js`, then run:

```sh title="Terminal"
npx vitest run missing-product.test.ts
```

The test expects an unknown product to return 404. Because Tinfra doesn't start, reset or stop this server, choose an ID that doesn't exist in the shared data. Stop the sample server yourself when you're finished.

To type the calls, [import its OpenAPI 3.1 document](/guides/generation#import-an-openapi-or-protobuf-file). Supertest may be simpler when you can import a Node.js app object; see [Tinfra and Supertest](/compare/supertest).
