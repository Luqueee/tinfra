---
title: 'Test microservices written in different languages'
description: 'Test a Node.js shop that calculates an order total using prices from a Go service.'
group: Recipes
order: 230
seoTitle: 'Test microservices in different languages | Tinfra'
---

The shop exposes a single HTTP endpoint for the order total. To calculate it, the shop needs the address of the pricing service. Both programs run from the same Tinfra project, each with its own start command. The test only calls the shop, so it doesn't depend on the language of either service.

## Requirements

Use Node.js 24 and Go 1.25 or newer. Both services run locally without Docker. Copy the `api/` directory, including `go.mod`, from [Test a Go backend](/recipes/go-backend#the-server) into an empty project and install the test dependencies in the project root:

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra @tinfra/cli vitest@5
```

## The Node.js service

The shop reads the pricing service's address from `PRICING_URL`. Its `/health` endpoint can respond even when pricing is unavailable, but `/total` needs a valid price in cents.

```ts title="shop.ts"
import { createServer } from 'node:http';

createServer(async (request, response) => {
  if (request.url === '/health') return void response.end();
  if (request.url !== '/total') return void response.writeHead(404).end();

  try {
    const price = await fetch(`${process.env.PRICING_URL}/price`);
    if (!price.ok) return void response.writeHead(502).end();
    const item = await price.json();
    if (!Number.isInteger(item?.cents)) return void response.writeHead(502).end();
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ total: item.cents * 2 }));
  } catch {
    response.writeHead(502).end();
  }
}).listen(Number(process.env.PORT), '127.0.0.1');
```

## Wire and test

The reference `ref(api, 'url')` tells Tinfra to wait for `api` before starting `shop` and to pass the resulting URL through `PRICING_URL`. Requesting `shop` in the test therefore starts both services.

```ts title="tinfra.config.ts"
import { fileURLToPath } from 'node:url';
import { ref, tinfra } from 'tinfra';
import { service } from 'tinfra/resources';

export default tinfra
  .bind(
    'api',
    service({
      cwd: fileURLToPath(new URL('./api/', import.meta.url)),
      command: ['go', 'run', '.'],
      listen: { env: 'PORT' },
      ready: { type: 'http', path: '/health', timeoutMs: 120_000 },
    }),
  )
  .bind('shop', ({ api }) =>
    service({
      command: [process.execPath, fileURLToPath(new URL('./shop.ts', import.meta.url))],
      listen: { env: 'PORT' },
      env: { PRICING_URL: ref(api, 'url') },
      ready: { type: 'http', path: '/health' },
    }),
  );
```

```ts title="order.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('the shop totals two items', async ({ shop }) => {
  const response = await fetch(`${shop.url}/total`);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ total: 5000 });
});
```

```sh title="Terminal"
npx tinfra test
```

The expected total is 5000 cents for two items at 2500 cents each. To check that the test detects a broken connection, replace `ref(api, 'url')` with `'http://127.0.0.1:1'` and rerun it. The shop still passes its health check, but `/total` returns 502 instead of 200. Restore the reference after the run.

## Follow a checkout across two Go services

In this separate project, a TypeScript test drives two Go services, Checkout and Billing. Both use the same PostgreSQL database, so the test can inspect the records each service creates.

[tinfra-demo:polyglot]

The [Go checkout example](/recipes/retry-after-lost-response) also covers a retry after Billing's response is lost. If the services live in different packages, use `cwd` to set each process's working directory as described in [Use Tinfra in a monorepo](/guides/projects#use-tinfra-in-a-monorepo).
