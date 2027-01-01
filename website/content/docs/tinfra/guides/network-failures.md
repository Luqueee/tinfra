---
title: 'Test retries and lost responses'
description: 'Break one HTTP call at a time with network() and check that a retry does not duplicate work.'
group: Guides
order: 32
seoTitle: 'HTTP fault injection for retry tests in TypeScript | Tinfra'
---

A client that retries after a failure can repeat work the server has already done. To test for this, `network()` declares the services your application calls. `open()` starts a local proxy for each one. The example needs no project file or Docker.

`net.survives()` runs your scenario as written, then repeats it with two clients at once, with one call broken at a time and with small changes to the input. Your `check` must hold after each attempt, so it should state what must be true in the service that owns the data.

> `network()` is a preview: its API may change in a minor version.

## What gets broken

| Attempt         | What happens                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------ |
| `twice at once` | Two clients run with the same `id` and data                                                            |
| `unreachable`   | The service never receives the call and the caller gets no response                                    |
| `reply lost`    | The service completes the call and the caller gets no response. Not tried for `GET`, `HEAD`, `OPTIONS` |
| `error 503`     | The service never receives the call and the caller gets status 503                                     |

When the client sees a failure after a broken call, Tinfra runs it once more with the same `id`. Whether that second run duplicates work depends on your application.

## When a crash fails the test

In `twice at once` no call is broken, so the application should accept or refuse each client. If a client crashes, the attempt is broken, also when `check` holds. A client crashes when:

- the status is 500 or more, whether `run` returns the `Response`, throws it or throws an error such as `HttpStatusError` that holds it in `response`;
- the typed client reports that it got no response;
- `run` throws a `TypeError` without a response, as `fetch` does when the connection closes.

If your application answers like this on purpose, set `allowCrashes: true` in the scenario. Then only `check` decides about `twice at once`.

The attempts with a broken call are different. An application may answer 503 while a service is down, so there only `check` decides. A small change that crashes the application always breaks, also with `allowCrashes: true`.

To send two different operations at the same time instead, such as two members leaving one team, [test them with `atOnce()`](/guides/concurrent-operations).

## Catch a duplicate write

The following two files need only Node.js 24. A function stands in for the billing service and writes one invoice per idempotency key; a request without a key is always written. The first test sends a key. The second omits it, so `survives` rejects with `Fragile`, whose message lists the attempts that broke the scenario.

```ts title="shop.ts"
export function createBilling() {
  const invoices: string[] = [];
  const keys = new Set<string>();
  // Stands in for Billing: it writes once per idempotency key.
  const handle = async (request: Request) => {
    const order = await request.text();
    const key = request.headers.get('idempotency-key');
    if (key === null || !keys.has(key)) invoices.push(order);
    if (key !== null) keys.add(key);
    return Response.json({}, { status: 201 });
  };
  const invoicesFor = (order: string) => invoices.filter((entry) => entry === order).length;
  return { handle, invoicesFor };
}

export function createCheckout(billingUrl: string, { sendKey }: { sendKey: boolean }) {
  return async (order: string): Promise<Response> => {
    try {
      const reply = await fetch(`${billingUrl}/invoices`, {
        method: 'POST',
        body: order,
        headers: sendKey ? { 'idempotency-key': order } : {},
      });
      return new Response(null, { status: reply.ok ? 201 : 502 });
    } catch {
      return new Response(null, { status: 502 });
    }
  };
}
```

```ts title="network.test.ts"
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Fragile, open } from 'tinfra';
import { network } from 'tinfra/resources';
import { createBilling, createCheckout } from './shop.ts';

async function scenario(sendKey: boolean) {
  const billing = createBilling();
  await using net = await open(network({ services: { billing: billing.handle } }));
  const checkout = createCheckout(net.url.billing, { sendKey });
  return await net.survives({
    run: (id) => checkout(id),
    check: (id) => assert.equal(billing.invoicesFor(id), 1),
    patience: 100,
  });
}

test('with a key, billing writes one invoice', { timeout: 60_000 }, async () => {
  await scenario(true);
});

test('without a key, a lost reply writes two invoices', { timeout: 60_000 }, async () => {
  await assert.rejects(scenario(false), (error) => {
    assert.ok(error instanceof Fragile);
    assert.match(error.message, /billing did POST \/invoices, but its reply was lost/);
    console.log(error.message);
    return true;
  });
});
```

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra
node --test network.test.ts
```

Both tests pass, the second because it expects the rejection. Its printed report also has a table, timings and the message of each failed `check`, and includes these lines:

```text title="Output (excerpt)"
✗ scenario: billing did POST /invoices, but its reply was lost
    The client saw 502, tried again and got 201
```

To record how long the scenario took, read `report.durationMs` on the report that `survives` returns, or `error.report.durationMs` if it throws `Fragile`. The value is rounded to the nearest millisecond. The printed report shows seconds.

## Break the call you choose

`http.faults(net)` from `tinfra/protocols` breaks the calls you name while your own code runs. Add this file next to `shop.ts`. In the first test your application stands between the test and billing; in the second the test calls billing itself.

```ts title="faults.test.ts"
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { open } from 'tinfra';
import { http } from 'tinfra/protocols';
import { network } from 'tinfra/resources';
import { createBilling, createCheckout } from './shop.ts';

const invoice = { method: 'POST', path: '/invoices' } as const;

test('checkout answers 502 when the reply of billing is lost', async () => {
  const billing = createBilling();
  await using net = await open(network({ services: { billing: billing.handle } }));
  const checkout = createCheckout(net.url.billing, { sendKey: true });
  const lost = http.faults(net).loseReply(invoice).once();

  const response = await lost.during(() => checkout('order-1'));

  assert.equal(response.status, 502);
  assert.equal((await checkout('order-1')).status, 201);
  assert.equal(billing.invoicesFor('order-1'), 1);
});

test('billing does not see a call that never reaches it', async () => {
  const billing = createBilling();
  await using net = await open(network({ services: { billing: billing.handle } }));
  const send = () =>
    fetch(`${net.url.billing}/invoices`, {
      method: 'POST',
      body: 'order-2',
      headers: { 'idempotency-key': 'order-2' },
    });
  const dropped = http.faults(net).unreachable(invoice).once();

  await assert.rejects(dropped.during(send), TypeError);

  assert.equal(billing.invoicesFor('order-2'), 0);
  assert.equal((await send()).status, 201);
});
```

| Fault         | What happens                                                                  |
| ------------- | ----------------------------------------------------------------------------- |
| `loseReply`   | The service does the work and the caller gets no reply                        |
| `unreachable` | The service never receives the call and the caller gets no response           |
| `respond`     | The service never receives the call and the caller gets the `status` you give |
| `latency`     | The call reaches the service after `delayMs`, or never if the caller gives up |

Select calls with `method` and `path` (`/orders/:id` matches one segment), or with `operation`, an operation that you declared with `http.define`. Then the `body` that `when` reads has the type of its body schema. Name the `service` when the network has more than one. `once()` breaks the first call that qualifies and `always()` every one. The other calls pass through as usual.

`during` returns what your function returns. When your function completes but no call could be broken, it rejects with `scenario_failed` instead, so a test cannot pass without its failure. It also does so when a lost reply is not confirmed: the service did not finish within five seconds. When your function throws, `during` rejects with that error and does not say whether a call was broken, so check the error that you expect.

### When the network was used before

A network does not know which of your code sent a call. On a network that already ran a fault or `survives`, a late call from earlier could be broken instead, so `during` breaks nothing and rejects. Use a new network, or tell the calls apart with `when`:

```ts
const lost = faults
  .loseReply({
    method: 'POST',
    path: '/charges',
    when: (request) => request.headers['idempotency-key'] === order.id,
  })
  .once();
```

`when` can read `method`, `path`, `query`, `headers` and `body`. The body is a copy of at most 1 MiB: a larger or compressed body reaches the service unchanged, but reading it fails and nothing is broken.

## Point it at a running service

To test a real service, pass its address instead of a function, as in `network({ services: { billing: 'http://localhost:4001' } })`. The service must run on this machine, and you start and stop it yourself. Open that declaration and give `net.url.billing` to your application so its calls pass through the proxy. If the application expects a fixed port, set `ports: { billing: 4101 }` in the declaration. Leaving the `await using` scope frees the port, even when an assertion fails.

When both services belong to a project, declare the target with `ref(billing, 'url')` and pass `ref(net, 'billing')` to the calling service. A reference supplies an address, not the controller. Each test gets its own controller by default.

## Describe the scenario

| Field                 | Meaning                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `run(id, data)`       | What the client does. It fails when it throws or returns a `Response`, or the answer of a typed client, that is not `ok` |
| `check(id, data)`     | What must be true in the end. It fails when it throws or returns `false`                                                 |
| `allowCrashes`        | Lets `twice at once` pass when a client crashes and `check` holds, `false` by default                                    |
| `example`, `variants` | Input data. With `example`, up to `changes` variations are tried, 100 by default                                         |
| `given(id, data)`     | Creates what must exist first; nothing is broken there                                                                   |
| `patience`            | Milliseconds the application may take to recover, 5000 by default                                                        |
| `seed`                | Repeats the small changes of an earlier report                                                                           |
| `signal`              | Stops the attempts, for example on a test timeout                                                                        |

A full run makes several attempts. If the runner stops the test first, increase the test timeout to allow the entire scenario to finish. Running `vitest` or `bun test` yourself, the limit is 5 seconds unless you [set another](/guides/troubleshooting#the-first-test-times-out-while-a-resource-starts).

## Limits

Outside `survives`, the proxy passes bodies on in both directions as they arrive, so server-sent events and large files work. While `survives` runs, it reads each HTTP/1.1 call and reply whole before breaking it. A chunked upload or a server-sent stream that ends can be broken too; one that never ends never arrives. WebSocket and other upgrades get status 501, an HTTP/2 connection is closed, and database connections cannot go through. The report lists what was refused. Each attempt breaks a single call. If the scenario fails with nothing broken, or the application never calls `url`, `survives` rejects with `scenario_failed`: fix the scenario or point the application at `net.url` first. Attempts leave their data behind, so `check` should look only at what belongs to its `id`. A passing run shows that `check` held in the attempts that ran, not that the application has no retry defects.

The [Go checkout example](/recipes/retry-after-lost-response) takes a different approach: it tests a lost reply with its own proxy and does not use `network()`. For signatures, see the [network source](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/protocols/network).
