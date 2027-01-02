---
title: 'Test two operations at once'
description: 'Send two different operations together with atOnce() and fail when the result matches neither order.'
group: Guides
order: 33
seoTitle: 'Race condition testing in TypeScript with atOnce() | Tinfra'
---

Two requests can each be correct alone and break something together: the last two members of a team leave at the same moment, both are told there is someone else left, and the team ends up empty. `atOnce()` sends two different operations at the same time and fails when the result is not what one after the other would leave, whichever goes first. You do not write that rule. Tinfra learns it by running both orders first. `atOnce()` needs no project file and no Docker.

> `atOnce()` is a preview: its API may change in a minor version.

## Catch a stale check

The following two files need only Node.js 24. `createTeams` keeps teams in memory and refuses to remove the last member. With `recheck`, it counts the members after its wait. Without it, it decides with the count it read before waiting, so both members can pass the check.

```ts title="teams.ts"
import { setTimeout } from 'node:timers/promises';

export function createTeams({ recheck }: { recheck: boolean }) {
  const teams = new Map<string, Set<string>>();

  return {
    create(team: string, members: string[]) {
      teams.set(team, new Set(members));
    },
    members(team: string) {
      return [...(teams.get(team) ?? [])].toSorted();
    },
    async leave(team: string, member: string) {
      const members = teams.get(team);
      if (!members) throw new Error('no such team');
      const before = members.size;
      // Stands for a query or a call that a real application makes here.
      await setTimeout(5);
      // Without `recheck`, this decides with what was true before the wait.
      const size = recheck ? members.size : before;
      if (size === 1) throw new Error('the last member cannot leave');
      members.delete(member);
    },
  };
}
```

```ts title="teams.test.ts"
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atOnce, TinfraError } from 'tinfra';
import { createTeams } from './teams.ts';

function scenario(recheck: boolean, signal: AbortSignal) {
  const teams = createTeams({ recheck });
  return atOnce({
    given: (id) => teams.create(id, ['ana', 'leo']),
    run: {
      'ana leaves': (id) => teams.leave(id, 'ana'),
      'leo leaves': (id) => teams.leave(id, 'leo'),
    },
    read: (id) => teams.members(id),
    signal,
  });
}

test('one member stays', { timeout: 60_000 }, async ({ signal }) => {
  await scenario(true, signal);
});

test('a stale check lets both leave', { timeout: 60_000 }, async ({ signal }) => {
  await assert.rejects(scenario(false, signal), (error) => {
    assert.ok(error instanceof TinfraError);
    assert.equal(error.code, 'neither_order');
    console.log(error.message);
    return true;
  });
});
```

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra
node --test teams.test.ts
```

Both tests pass, the second because it expects the rejection. The attempt number and the timings can differ between runs:

```text title="Output"
✔ one member stays (1943.266795ms)
Sent at once, `ana leaves` and `leo leaves` leave a result that neither order leaves (attempt 1 of 100).
  ana leaves: got ok
  leo leaves: got ok
`read` compared with `ana leaves` then `leo leaves`, which is closest:
  `leo leaves` is refused in that order
  value: expected [ 'leo' ], got []
✔ a stale check lets both leave (1105.764104ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3229.246517
```

Run one after the other, the second member to leave is refused. Run together without `recheck`, both are accepted and `read` finds nobody.

## Describe the scenario

| Field            | Meaning                                                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `given(id)`      | Optional. Creates the data that both operations touch. What it returns is the `data` passed to `run` and `read`                                      |
| `run`            | Exactly two operations, by name, each `(id, data)`. One is refused when it throws or returns a `Response`, or the answer of a typed client, not `ok` |
| `read(id, data)` | What a user can see afterwards                                                                                                                       |
| `tries`          | How many times to send both at once, 100 by default                                                                                                  |
| `signal`         | Stops the attempts, for example on a test timeout                                                                                                    |

Point it at an application whose data you can throw away. With the default `tries`, a full run sends each operation more than 100 times, nothing removes what `given` creates, and Tinfra cannot tell which system your functions call.

Each run gets a new `id`, so it can have data of its own. Tinfra runs each order twice, one operation after the other, and then sends both at once up to `tries` times, stopping at the first result that neither order explains. A full run takes several seconds with a slow application, so give the test a timeout that fits all of it.

## Choose what `read` returns

Return what a user can see of that data: the members of a team, the balance of an account, the status of an order. Leave out dates and identifiers that the application creates, and put lists in a fixed order. Otherwise two runs of the same order differ, and `atOnce` rejects with `scenario_failed` and names the place. The attempt's `id` may stay.

For an HTTP application, return the body, not the `Response`, which cannot be compared:

```ts
read: async (id) => (await fetch(`${baseUrl}/teams/${id}/members`)).json(),
```

`atOnce` also rejects with `scenario_failed` when it cannot judge for other reasons, such as an operation that is refused in both orders.

## Refused operations

An application may protect itself by refusing one of the two. That passes when one order refuses the same operation and leaves the same result. If a result matches neither order and an operation was refused, Tinfra sends that operation once more and reads again. So a 409 that works on the second try passes.

## Crashes

If both members try to leave, the application can refuse one with a 409. A 500 is a crash, even if the same member stays on the team. `atOnce` counts a crash when:

- the status is 500 or more, whether the operation returns the `Response`, throws it or puts it in the `response` of an error such as `HttpStatusError`;
- the typed client reports that it got no response;
- the operation throws a `TypeError` without a response. `fetch` does this when the connection closes. A bug in your own code can do it too.

A crash fails the test with `operation_crashed`, even if the result is what one of the orders leaves. The attempts go on after a crash, so the message can say how often it happened. A result that neither order leaves still stops at once with `neither_order`.

```text title="Output"
Sent at once, the application crashed, although each result is what one of the orders leaves:
  change source: got 500, in 39 of 100 attempts
If you expect this, set `allowCrashes: true`.
```

An operation that crashes in one of the two orders, one after the other, fails before anything is sent at once. One that is refused or crashes in both orders rejects with `scenario_failed`.

If your application is expected to crash, for example on a conflict, set `allowCrashes: true` in the scenario. A crash is then a refusal like any other.

Some clients, such as axios, have their own kind of response. Tinfra does not see the status in it. Return a `Response` with that status:

```ts
'ana leaves': async (id) => {
  const { status } = await api.delete(`/teams/${id}/members/ana`, { validateStatus: () => true });
  return new Response(null, { status });
},
```

## When to use another check

Use `atOnce` for two different operations that can arrive together. To test the same operation sent twice, use [`check.idempotency`](/guides/network-failures#submit-the-same-intent-twice). To test a call that is lost between two services, use [`check.resilience`](/guides/network-failures). Both check a rule that you write.

## Limits

`read` is called as soon as both operations have answered. If your application finishes work after answering, such as in a queue or an event handler, `read` must wait for that work, or what it breaks goes unnoticed. A passing run says that the attempts that ran, with these two operations and this data, matched one of the orders on this machine. It does not prove that there is no race condition. `atOnce` is the wrong tool for an application that is approximate on purpose, such as a counter that may lag or lose an update under load. Attempts leave their data behind.
