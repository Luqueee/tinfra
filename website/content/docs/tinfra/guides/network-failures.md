---
title: 'Test retries and lost responses'
description: 'Break one HTTP call at a time with network() and check that a retry does not duplicate work.'
group: Guides
order: 32
seoTitle: 'HTTP fault injection for retry tests in TypeScript | Tinfra'
---

A client that retries after a failure can repeat work the server has already done. To test for this, `network()` declares the services your application calls, and `open()` starts a local proxy for each one. `check.resilience` from `tinfra/checks` runs your call once with nothing broken, then again under each fault, and asks your `verify` what must hold. The examples need no project file or Docker.

> `network()` is a preview: its API may change in a minor version.

## Catch a duplicate write

The following two files need only Node.js 24. A function stands in for the billing service and writes one invoice per idempotency key; a request without a key is always written. The first test sends a key. The second omits it, so the check rejects with `CheckError`.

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
        headers: { 'x-order': order, ...(sendKey && { 'idempotency-key': order }) },
      });
      return new Response(null, { status: reply.ok ? 201 : 502 });
    } catch {
      return new Response(null, { status: 502 });
    }
  };
}
```

```ts title="resilience.test.ts"
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { open } from 'tinfra';
import { check, CheckError } from 'tinfra/checks';
import { http } from 'tinfra/protocols';
import { network } from 'tinfra/resources';
import { createBilling, createCheckout } from './shop.ts';

async function scenario(sendKey: boolean) {
  const billing = createBilling();
  await using net = await open(network({ services: { billing: billing.handle } }));
  const checkout = createCheckout(net.url.billing, { sendKey });
  return await check.resilience({
    // Only the calls of this scenario are broken: the order is its id.
    faults: http.faults(net, { when: (request, { id }) => request.headers['x-order'] === id }),
    run: ({ id }) => checkout(id),
    read: ({ id }) => billing.invoicesFor(id),
    // A client that got 502 sends the same order once more.
    retryOnce: (attempt) => attempt.kind === 'response' && attempt.result.status === 502,
    verify: ({ state }) => state === 1,
  });
}

test('with a key, billing writes one invoice', async () => {
  const report = await scenario(true);
  console.log(report.scenarios);
});

test('without a key, a lost reply writes two invoices', async () => {
  await assert.rejects(scenario(false), (error) => {
    assert.ok(CheckError.is(error));
    assert.equal(error.report.verdict, 'failed');
    assert.match(error.message, /loseReply billing POST \/invoices/);
    const attempts = error.traces[0]?.attempts;
    assert.equal(attempts?.length, 2); // The client did retry.
    assert.equal(attempts.at(-1)?.state, 2);
    console.log(error.message);
    return true;
  });
});
```

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra
node --test resilience.test.ts
```

Both tests pass, the second because it expects the rejection. Its message is:

```text title="Output"
check.resilience failed:
  scenario: fault 2 (loseReply billing POST /invoices): `verify` returned false
```

`http.faults(net)` derives the faults from the calls that the healthy run made, and tries each call in three ways, one scenario each:

| Fault         | What happens                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------ |
| `unreachable` | The service never receives the call and the caller gets no response                                    |
| reply lost    | The service completes the call and the caller gets no response. Not tried for `GET`, `HEAD`, `OPTIONS` |
| `error 503`   | The service never receives the call and the caller gets status 503                                     |

Here the healthy run made one call, so `fault 1` to `fault 3` are these three, in this order. Give `when` so that only calls of the current scenario are broken: every scenario gets a new `id`, and the network has been used before.

## Decide what passes

`verify` receives `attempts`, the final `result`, what `read` returned as `state` and, under a fault, what it saw as `fault`. It accepts a boolean or assertions, sync or async: `true` or nothing passes, and `false` or a throw fails. A forgotten `return` before a comparison reads as "no failure", so enable the lint rule `no-unused-expressions` as `error`.

The healthy run must be accepted before any fault is tried. Under a fault, these rules apply:

- With `retryOnce`, the client must end with an accepted answer. Otherwise the check fails with `not_recovered`, also when a fault explains the last failure. A last answer of 500 that no fault explains is reported as a crash instead.
- `retryOnce` is a conditional resend: `attempts.length` in `verify` says whether it happened. It is not asked about a `TypeError` that no client classified as a transport failure: that is reported as a bug.
- Without `retryOnce`, a failure that the fault explains is not a violation. It is listed in `excused` on the report.
- A result whose status Tinfra cannot read, such as a plain value or another client's response object, is judged only by `verify`.

A count alone can pass while the wrong row was saved. To check a business rule, link the saved row to the operation that got the success, such as an order ID from the response to the row with that ID.

## Break the call you choose

`http.faults(net)` from `tinfra/protocols` also breaks the calls you name while your own code runs. Add this file next to `shop.ts`. In the first test your application stands between the test and billing; in the second the test calls billing itself.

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

A network does not know which of your code sent a call. On a network that already ran a fault or a check, a late call from earlier could be broken instead, so `during` breaks nothing and rejects. Use a new network, or tell the calls apart with `when`:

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

## Submit the same intent twice

`check.idempotency` runs your call once, then twice in a row and twice at once, each on a fresh `id`. It injects no fault unless you give `faults`. `verify` receives `mode` and `results` and says what must hold; equal answers are not required. Add this test to `faults.test.ts`, and import `check` from `tinfra/checks`:

```ts
test('two submissions of one order write one invoice', async () => {
  const billing = createBilling();
  await using net = await open(network({ services: { billing: billing.handle } }));
  const checkout = createCheckout(net.url.billing, { sendKey: true });

  await check.idempotency({
    run: ({ id }) => checkout(id),
    read: ({ id }) => billing.invoicesFor(id),
    verify: ({ results, state }) => results.every((reply) => reply.status === 201) && state === 1,
  });
});
```

To send two different operations at the same time instead, such as two members leaving one team, [test them with `check.concurrency`](/guides/concurrent-operations).

## Point it at a running service

To test a real service, pass its address instead of a function, as in `network({ services: { billing: 'http://localhost:4001' } })`. The service must run on this machine, and you start and stop it yourself. Open that declaration and give `net.url.billing` to your application so its calls pass through the proxy. If the application expects a fixed port, set `ports: { billing: 4101 }` in the declaration. Leaving the `await using` scope frees the port, even when an assertion fails.

When both services belong to a project, declare the target with `ref(billing, 'url')` and pass `ref(net, 'billing')` to the calling service. A reference supplies an address, not the controller. Each test gets its own controller by default.

A service that the project borrows with `external()` gets no fault until its binding allows it. Name the operations of its HTTP client, and cap the work if you need to:

```ts
export const project = tinfra
  .configure({ limits: { maxScenarios: 50 } })
  .bind('billing', external({ url }), {
    client: http.bind(billingContract),
    allow: { faults: ['createInvoice'] },
    limits: { maxInjections: 5 },
  });
```

## Describe the scenario

| Field            | Meaning                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------- |
| `run`            | What the client does, with `{ id, data, signal }`. Return the result; a thrown refusal leaves no result |
| `read`           | Observes what the calls left. `verify` receives it as `state`                                           |
| `verify`         | What must be true in the end                                                                            |
| `input`, `cases` | One input, or named inputs that each run on their own. Without `given`, the input is `data`             |
| `given`          | Creates the data of one scenario before anything is broken, with `{ input, id, signal }`                |
| `faults`         | What to break. Required by `resilience`, optional in `idempotency`                                      |
| `retryOnce`      | `resilience` only. Asked after the first attempt: only `true` sends the same intent again               |
| `vary`           | `resilience` only. `{ count, seed }` tries small changes of each case's input after the faults          |
| `budget`         | `maxScenarios`, `maxInjections` and `timeoutMs` for this check                                          |
| `signal`         | Stops the check, for example on a test timeout                                                          |

## Limits

By default one check runs at most 500 scenarios and 5,000 injections in 120,000 ms; `budget` can lower or raise these. The `limits` of a project apply to each check that uses its faults or gets the `signal` of its test. The lowest limit wins, and a `budget` that asks for more is refused. Reaching a limit ends the check as `incomplete`, which is not a pass, unless it had already found a violation. A full run makes several attempts. If the runner stops the test first, increase the test timeout. Running `vitest` or `bun test` yourself, the limit is 5 seconds unless you [set another](/guides/troubleshooting#the-first-test-times-out-while-a-resource-starts).

A call that no fault selects passes as it arrives, so server-sent events and large files work. WebSocket and other upgrades get status 501, an HTTP/2 connection is closed, and database connections cannot go through. If everything else holds, a check that meets one ends `incomplete` and names it. Attempts leave their data behind, so `read` should look only at what belongs to the scenario.

The [Go checkout example](/recipes/retry-after-lost-response) runs `check.resilience` between two real services and PostgreSQL. For signatures, see the [network source](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/src/protocols/network).
