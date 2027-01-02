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
[success] Ready: resources start when a test asks for them
✔ the service received the inventory URL (11.598204ms)
ℹ tests 1
…
ℹ pass 1
ℹ fail 0
```

The assertion is the same one you would write with Vitest: the body returned by `api` equals `inventory.url`, so the URL reached the service process.

## Run with Bun's test runner

This needs `bun` on your `PATH`. Tinfra starts `bun test --isolate`, so every file gets its own scopes.

Bun's per-test options (`timeout`, `retry`, `repeats`) go in the options object, before the callback. `needs` in the same object is optional: without it, Tinfra reads the names [from the callback](/guides/projects#how-a-test-says-what-it-uses).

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
[success] Ready: resources start when a test asks for them
bun test v1.5.0 (9749a871a)

 1 pass
 0 fail
…
```

## Wait for a state, or run every step

`tinfra/checks` works the same under every runner. `check.eventually` repeats an assertion, one attempt at a time, until it holds or the time runs out. It repeats only the assertion, so put no action in it. With `stableForMs` the assertion must keep holding that long.

`check.sweep` runs every step of one expensive scenario, also after a step failed, and rejects once at the end naming each failed step. A step fails when it throws or returns anything but `true` or nothing.

```ts
import { check } from 'tinfra/checks';

let stored = 0;
setTimeout(() => (stored = 1), 100);

await check.eventually(() => stored === 1, { timeoutMs: 5000 });

await check.sweep(async (step) => {
  await step('stored once', () => stored === 1);
  await step('nothing else', () => stored < 2);
});
```

## Stop work when a test times out

A runner that stops a slow test does not stop what the test started. Each test gets a `signal` in its second argument, separate from the bindings. Pass it to what can be cancelled, such as `fetch`, a [concurrency check](/guides/concurrent-operations) or another [check](/guides/network-failures), which take it as `signal`:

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

Use `start` to try a request without a test runner. The `api` service needs the inventory URL, so Tinfra resolves `inventory` too. Only the binding you ask for appears in `env.values`.

```ts title="script.ts"
import t from './tinfra.config.ts';

await using env = await t.start({ needs: ['api'] });
const response = await fetch(env.values.api.url);
console.log(await response.text());
```

```sh title="Terminal"
node script.ts
```

```text title="Output"
http://localhost:4000
```

The response is the address the service received. To read the same binding in the script, call `await env.get('inventory')`. For several bindings, `await env.get(['inventory', 'api'])` returns them in that order and reuses the running service. With `needs: []`, nothing starts until the first `get`.

With `needs: ['api']`, TypeScript knows `env.values.api` is present. If you build the list at runtime, `api` might be missing. Check `env.values.api` before reading its URL, or call `await env.get('api')` if you need the service either way.

Finish all requests before the script leaves the `await using` scope. Tinfra stops the API then, but leaves the external inventory alone. If you manage the lifetime by hand, call `await env.close()`.

If a single function owns the work, use `run` instead. It closes the project before returning the result, even if the function throws:

```ts title="check.ts"
import assert from 'node:assert/strict';
import t from './tinfra.config.ts';

const body = await t.run({ needs: ['api'] }, async ({ api }, { get, signal }) => {
  const response = await fetch(api.url, { signal });
  return { actual: await response.text(), expected: (await get('inventory')).url };
});
assert.equal(body.actual, body.expected);
```

Run `node check.ts`. A successful check prints nothing. The [Go checkout example](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/go-checkout) uses two separate sessions to run Go tests against different PostgreSQL servers.
