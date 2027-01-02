---
title: 'Test two operations at once'
description: 'Send two different operations together with check.concurrency() and fail when the result matches neither order.'
group: Guides
order: 33
seoTitle: 'Race condition testing in TypeScript with check.concurrency() | Tinfra'
---

Two requests can each be correct alone and break something together: both are told the order is theirs, or one is told so and the other one's data is stored. `check.concurrency()` runs two different operations one after the other, in both orders, and then at the same time. It fails when the result at once is not what one of the orders leaves, and when your own rule, `verify`, does not hold. It needs no project file and no Docker.

## Catch a shared draft

The following two files need only Node.js 24. `createShop` takes one payment per order: the first request gets 201 and any later one gets 409. With `sharedDraft`, both requests write their amount to one draft before a slow call, so the accepted request can store the amount of the other one.

```ts title="orders.ts"
import { setTimeout } from 'node:timers/promises';

export function createShop({ sharedDraft }: { sharedDraft: boolean }) {
  const drafts = new Map<string, number>();
  const orders = new Map<string, number>();

  return {
    amount: (id: string) => orders.get(id),
    async place(id: string, amount: number) {
      if (orders.has(id)) return new Response(null, { status: 409 });
      drafts.set(id, amount);
      // Stands for a call to a payment service.
      await setTimeout(20);
      if (orders.has(id)) return new Response(null, { status: 409 });
      // With `sharedDraft`, the other request may have replaced the draft during the wait.
      orders.set(id, sharedDraft ? (drafts.get(id) ?? amount) : amount);
      return new Response(null, { status: 201 });
    },
  };
}
```

```ts title="orders.test.ts"
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, CheckError } from 'tinfra/checks';
import { createShop } from './orders.ts';

function race(sharedDraft: boolean, signal: AbortSignal) {
  const shop = createShop({ sharedDraft });
  return check.concurrency({
    given: ({ id }) => id,
    run: {
      small: ({ data }) => shop.place(data, 100),
      large: ({ data }) => shop.place(data, 999),
    },
    read: ({ data }) => shop.amount(data),
    verify: ({ results, state }) => {
      assert.equal(state, results.small.status === 201 ? 100 : 999, 'stored the other amount');
    },
    signal,
  });
}

test('the stored amount is the accepted one', { timeout: 60_000 }, async ({ signal }) => {
  await race(false, signal);
});

test('a shared draft stores the other amount', { timeout: 60_000 }, async ({ signal }) => {
  await assert.rejects(race(true, signal), (error) => {
    assert.ok(CheckError.is(error) && error.report.verdict === 'failed');
    // Only a pair is compared with the orders, so the failure is in the operations sent at once.
    assert.deepEqual(
      error.report.violations.map(({ stage }) => stage),
      ['verify', 'compare'],
    );
    console.log(error.message);
    return true;
  });
});
```

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra
node --test orders.test.ts
```

Both tests pass, the second because it expects the rejection. The message it prints says what failed twice: your rule, and the comparison with the two orders.

```text title="Output"
check.concurrency failed:
  scenario: at once 1: `verify` threw: stored the other amount
999 !== 100
  scenario: at once 1: Sent at once, `small` and `large` leave a result that neither order leaves (attempt 1 of 100).
  small: got 201
  large: got 409
`read` is the same as after `large` then `small`; only what was accepted differs:
  `small` is refused in that order
  `large` is accepted in that order
  `read` returned 999
  4 of 104 planned scenarios passed.
```

The message goes on with the scenarios that did not run. The check stops at the first pair that fails.

## Describe the scenario

| Field             | Meaning                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| `run`             | Exactly two operations, by name. Each receives `{ id, signal, data }` and returns its answer            |
| `read`            | What a user can see afterwards. It also receives `results`, the answers by name, with their own types   |
| `verify`          | Optional. A rule that must hold, given `{ results, state }`. `state` is what `read` returned            |
| `given`           | Optional. Creates the data of one run from `{ id, signal, input }`. Without it, `data` is the `input`   |
| `input` / `cases` | Optional. One input, or several by name. Each case is checked on its own                                |
| `faults`          | Optional. A [network fault](/guides/network-failures), injected the same way in the orders and in pairs |
| `attempts`        | How many times to try both at once for each case. 100 by default, 10,000 at most                        |
| `budget`          | The most `maxScenarios`, `maxInjections` and `timeoutMs`: 500, 5,000 and 120 seconds by default         |
| `signal`          | Stops the check, for example on a test timeout                                                          |

Each run gets a new `id`. Its data is fresh only if `given` creates it. Without `given`, all runs share `input`, so one run sees what another changed. The check runs `a` then `b` and `b` then `a`, runs both orders again at least one second later, and then tries both at once. Each run counts as one scenario of the budget. A run that does not fit in `maxScenarios` or in the time leaves the result `incomplete`, which is not a pass.

Point it at an application whose data you can throw away. Nothing removes what `given` creates, and the operations run more than 100 times.

## Return what each operation answered

The check reads the answer of each operation to decide whether it was accepted. A `Response` or a typed client result that is not `ok`, with a status below 500, is a refusal. A status of 500 or more is a [crash](#crashes-and-refusals). Any other value is accepted. Write `return`, or use an arrow function without braces:

```ts
run: {
  // The 409 is lost: the check sees `undefined` and counts it as accepted.
  small: async ({ data }) => {
    await shop.place(data, 100);
  },
  large: ({ data }) => shop.place(data, 999),
},
```

The same applies to `verify`. It fails on `false`, on a thrown error and on a rejected promise, and passes on `true` or nothing. A block body that only compares and returns nothing passes whatever the values are, so use `assert` or `expect`, and enable the lint rule `no-unused-expressions` as an error.

## Choose what `read` returns

Return what a user can see of that data: the members of a team, the balance of an account, the status of an order. Leave out dates and identifiers that the application creates, and put lists in a fixed order. Otherwise two runs of the same order differ, and the check rejects and names the place. The run's `id` may stay in strings, arrays and plain objects. The check does not replace it inside other values, such as a `Map`, a `Set` or a class instance: remove it there.

For an HTTP application, return the body, not the `Response`, which cannot be compared:

```ts
read: async ({ id }) => (await fetch(`${baseUrl}/teams/${id}/members`)).json(),
```

## Write a rule with `verify`

The comparison only knows what the two orders leave. If both orders are already wrong, both pairs can match them. `verify` states what must always be true, for example that two people never get the same turn:

```ts
verify: ({ results }) => results.ana.turn !== results.leo.turn,
```

It runs after each order and after each pair. If it fails in an order, the check stops before any pair and says that the rule fails without sending both at once. A pair that breaks the rule and also matches neither order reports both.

## Crashes and refusals

An application may protect itself by refusing one of the two. That passes when one order refuses the same operation and leaves the same result. An operation that is refused in both orders leaves nothing to test, and the check rejects.

Nothing is sent again. A conflict that your application expects the client to retry is a refusal here, so put the retry inside the operation if your real client does it.

The check also fails, even if the result is what one of the orders leaves, when an operation:

- gets a status of 500 or more, or a gRPC status of a crash;
- gets no response, such as a closed connection or a timeout;
- throws an error that says nothing about a protocol, such as a bug in your own code.

If your application answers 500 by design, turn that answer into a refusal inside the operation:

```ts
small: async ({ data }) => {
  const answer = await shop.place(data, 100);
  return answer.status === 500 ? new Response(null, { status: 409 }) : answer;
},
```

A failure in one of the orders ends the case before any pair.

## Run it under a network fault

With `faults`, the four orders run under the same fault as the pairs, each with a fresh injection. A slow dependency or a lost reply is then part of what the pairs are compared with, not a difference that the check reports as a race. The operation must recover from a lost reply, for example by asking what happened. If it returns 502 or throws instead, the first order fails as a crash and no pair runs. If the fault did not reach a pair in the way it reached the orders, the result is `incomplete`.

## When to use another check

Use `check.concurrency` for two different operations that can arrive together. To test the same operation sent twice, use [`check.idempotency`](/guides/network-failures#submit-the-same-intent-twice). To test a call that is lost between two services, use [`check.resilience`](/guides/network-failures). Both check a rule that you write.

## Limits

`read` is called as soon as both operations have answered. If your application finishes work after answering, such as in a queue or an event handler, `read` must wait for that work, or what it breaks goes unnoticed. A passing run says that the attempts that ran, with these two operations and this data, matched one of the orders on this machine. It does not prove that there is no race condition. This check is the wrong tool for an application that is approximate on purpose, such as a counter that may lag or lose an update under load.
