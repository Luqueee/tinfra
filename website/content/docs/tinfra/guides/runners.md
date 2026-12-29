---
title: Use node:test or Bun
description: Run the same project with Node's test runner, Bun's test runner or a plain script.
group: Guides
order: 85
---

The same project file works with every runner, so switching changes only your test files and the command. The adapter a test file imports must match the `--runner` flag. Vitest is the default.

| Runner | Adapter                            | Command                          |
| ------ | ---------------------------------- | -------------------------------- |
| Vitest | `vitest` from `tinfra/vitest`      | `tinfra test`                    |
| Node   | `nodeTest` from `tinfra/node-test` | `tinfra test --runner=node:test` |
| Bun    | `bunTest` from `tinfra/bun-test`   | `tinfra test --runner=bun:test`  |

## Before you start

Use the `server.ts` and `tinfra.config.ts` from [Share services between tests](/guides/projects#declare-the-bindings). Keep each runner's test files in their own folder: when you pass no file arguments, one runner also picks up the files meant for the others.

## Run with Node's test runner

Keep runner imports in test files, not in the config, because the CLI loads the config before the runner starts. Node also requires the `.ts` extension in the import of the config.

```ts title="node/users.test.ts"
import assert from 'node:assert/strict';
import { nodeTest } from 'tinfra/node-test';
import t from '../tinfra.config.ts';

const test = t.test(nodeTest);

test('the service received the inventory URL', async ({ api, inventory }) => {
  assert.equal(await (await fetch(api.url)).text(), inventory.url);
});
```

```sh title="Terminal"
npx tinfra test --runner=node:test node/users.test.ts
```

```text title="Output"
[start] Starting resources
[success] Ready: inventory, api
✔ the service received the inventory URL (11.598204ms)
ℹ tests 1
…
ℹ pass 1
ℹ fail 0
```

The assertion is the same one you would write with Vitest: the body returned by `api` equals `inventory.url`, so the URL reached the service process.

## Run with Bun's test runner

This needs `bun` on your `PATH`. Tinfra starts `bun test --isolate`, so every file gets its own scopes.

Bun's per-test options (`timeout`, `retry`, `repeats`) can be passed only in explicit mode, where the options object also lists the test's bindings in `needs`. With [inference](/guides/projects#how-tinfra-infers-what-a-test-uses) on, a test that has options but no `needs` fails to load.

```ts title="bun/users.test.ts"
import { expect } from 'bun:test';
import { bunTest } from 'tinfra/bun-test';
import t from '../tinfra.config';

const test = t.test(bunTest);

test('the service received the inventory URL', async ({ api, inventory }) => {
  expect(await (await fetch(api.url)).text()).toBe(inventory.url);
});
```

```sh title="Terminal"
npx tinfra test --runner=bun:test bun/users.test.ts
```

```text title="Output"
[start] Starting resources
[success] Ready: inventory, api
bun test v1.5.0 (9749a871a)

 1 pass
 0 fail
…
```

## Stop work when a test times out

A runner that stops a slow test does not stop what the test started. Each test gets a `signal` in its second argument, separate from the bindings. Pass it to what can be cancelled, such as `fetch`, [`atOnce`](/guides/concurrent-operations) or [`survives`](/guides/network-failures):

```ts
test('downloads the report', { needs: ['api'], timeout: 2_000 }, async ({ api }, { signal }) => {
  const response = await fetch(`${api.url}/report`, { signal });
  assert.equal(response.status, 200);
});
```

| Runner | When `signal` aborts                                                                                       |
| ------ | ---------------------------------------------------------------------------------------------------------- |
| Vitest | When Vitest stops the test                                                                                 |
| Node   | When Node stops the test, and also after it ends                                                           |
| Bun    | When the `timeout` of that test passes. Without one it never aborts, because Bun does not provide a signal |

## Start a project from a script

Use `start` when you want the services without a test runner, for example to try a request by hand. It acquires the names you list and their dependencies. `await using` releases them when the script leaves that scope.

```ts title="script.ts"
import t from './tinfra.config.ts';

await using env = await t.start(['api', 'inventory']);
console.log(await (await fetch(env.api.url)).text());
```

```sh title="Terminal"
node script.ts
```

```text title="Output"
http://localhost:4000
```

The script prints the response but asserts nothing; it shows the wiring rather than testing it.

Await all work that depends on the services before the scope ends, because they stop when `env` goes out of scope. The [Go checkout example](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/go-checkout) uses explicit sessions to test a lost reply and a retry.
