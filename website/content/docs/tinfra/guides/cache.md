---
title: Test a Redis-compatible cache
description: Run tests against a fresh Redis, Valkey or Dragonfly server and assert on its keys with a built-in client.
group: Guides
order: 42
---

`redis()`, `valkey()` and `dragonfly()` start a server that speaks the Redis protocol. Tinfra owns that server, from start to removal. The test also gets a `client` for it, so you don't need to install a Redis library. The client connects when a test first uses it.

## Before you start

- Docker running.
- A project with `"type": "module"` in `package.json` and `vitest@5` installed.
- `tinfra` and `@tinfra/cli` from the same preview build. The imports and `ttlMs` below use the preview API.

To try the three servers from a checkout of the preview branch, run `bun run example:cache` from the repository root after `bun install --frozen-lockfile`.

## Declare the cache

The `fresh` option decides how long a server lives and who sees its keys. `fresh: 'test'` starts a separate server for each test, and for services that depend on it. `'suite'` starts one per test file. Without `fresh`, the server lives for the session and tests share keys.

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { redis } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra.use(docker()).bind('cache', redis(), { fresh: 'test' });
```

For another engine, replace `redis()` with `valkey()` or `dragonfly()`.

> The server has no password and listens on `127.0.0.1` for one session: `redis({ password: '...' })` requires one. Keep it out of logs.

## Write the test

```ts title="cache.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('stores a session', async ({ cache }) => {
  await cache.client.set('session:1', 'ana', { ttlMs: 60_000 });
  expect(await cache.client.get('session:1')).toBe('ana');
  expect(await cache.client.count('session:*')).toBe(1);
  expect(await cache.client.delete('session:1')).toBe(true);
});

test('starts empty', async ({ cache }) => {
  expect(await cache.client.count()).toBe(0);
});
```

```sh title="Terminal"
npx tinfra test
```

```text title="Output"
[start] Starting resources
[success] Ready: resources start when a test asks for them
…
 Test Files  1 passed (1)
      Tests  2 passed (2)
```

No server exists before a test asks for one. With `fresh: 'test'`, each test gets its own.

The first test checks that the server stores, returns, counts and deletes a key. It does not wait for the 60-second expiry. The second test expects an empty server, but the first one deletes its own key, so this result alone would not show that the two tests used different servers. That guarantee comes from `fresh: 'test'`.

## Run files in parallel

With `fresh: 'test'`, tests in parallel files cannot read each other's keys or receive each other's messages, at the cost of one container start per test. `fresh: 'suite'` reduces that to one per file, but tests in a file then share keys, so give each test its own key prefix.

The [cache client reference](/reference/cache-client) lists every method, including expiry, logical databases and publish/subscribe. The [cache example](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/cache) runs one test against all three engines.
