---
title: Share services between tests
description: Share services and values, attach named clients to endpoints and set cleanupTimeoutMs for the project.
group: Guides
order: 80
---

Declare shared resources in `tinfra.config.ts`. The project defines which resources Tinfra manages and how long they live. Tests request the bindings they need by name.

If a test only calls a server that's already running, you can [send a raw request](/guides/http-contracts#send-a-raw-request) without defining a project.

## Before you start

You need Node.js 24. No Docker. In an empty directory:

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra @tinfra/cli vitest@5
```

Save a small service that replies with the inventory URL it was given. That makes the configuration visible to a test:

```ts title="server.ts"
import { createServer } from 'node:http';

createServer((req, res) => {
  res.end(req.url === '/health' ? 'ok' : (process.env.INVENTORY_URL ?? ''));
}).listen(Number(process.env.PORT), '127.0.0.1');
```

## Declare the bindings

The three kinds of binding here have different owners:

- `inventory` is `external`. It stands for a system that already runs, so you own it: Tinfra passes its URL on and never starts or stops it. Nothing in this example calls it, so nothing has to listen there.
- `api` is a `service`. Tinfra starts the process and stops it.
- `scratch` and `admin` are each a `value`: an object created in the test process, with a scope and an optional `dispose`.

```ts title="tinfra.config.ts"
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ref, tinfra } from 'tinfra';
import { external, service } from 'tinfra/resources';

export default tinfra
  .bind('inventory', external({ url: 'http://localhost:4000' }))
  .bind('api', ({ inventory }) =>
    service({
      command: [process.execPath, fileURLToPath(new URL('./server.ts', import.meta.url))],
      listen: { env: 'PORT' },
      env: { INVENTORY_URL: ref(inventory, 'url') },
      ready: { type: 'http', path: '/health', timeoutMs: 5000 },
    }),
  )
  // A new directory for every test, removed when the test ends.
  .value('scratch', () => mkdtemp(join(tmpdir(), 'tinfra-scratch-')), {
    scope: 'test',
    dispose: (dir) => rm(dir, { recursive: true, force: true }),
  })
  // Built once per worker and shared by its tests.
  .value('admin', () => ({ id: randomUUID() }), { scope: 'session' });
```

`ref(inventory, 'url')` is not the URL yet: Tinfra resolves it when it starts `api`. A value that returns an object with `Symbol.asyncDispose` needs no `dispose` option, because Tinfra cleans it up through that method.

## Ask for bindings in a test

A callback receives only the names it destructures. `api` depends on `inventory`, so Tinfra starts both, but a test gets `inventory` only when it destructures it.

This test compares the body returned by `api` with `inventory.url`. It passes only if the URL reached the service process. It says nothing about the inventory system itself, which the service never calls.

```ts title="users.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('the service received the inventory URL', async ({ api, inventory }) => {
  expect(await (await fetch(api.url)).text()).toBe(inventory.url);
});
```

The second file shows the two lifetimes, `test` and `session`:

```ts title="session.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);
const seen: { admin?: string; scratch?: string } = {};

test('records what it was given', ({ admin, scratch }) => {
  seen.admin = admin.id;
  seen.scratch = scratch;
});

test('shares the admin, not the directory', ({ admin, scratch }) => {
  expect(admin.id).toBe(seen.admin);
  expect(scratch).not.toBe(seen.scratch);
});
```

```sh title="Terminal"
npx tinfra test
```

```text title="Output"
[start] Starting resources
[success] Ready: inventory, api
…
 Test Files  2 passed (2)
      Tests  3 passed (3)
```

The first test only records what it received. The second shows that both tests got the same `admin` object and different `scratch` paths; it does not check that the first directory was removed.

A `session` value is shared within one worker process, not across workers. Files that run in different workers each build their own.

## Start only some bindings

A file argument chooses which tests run. `--only` chooses which bindings Tinfra starts; their dependencies start with them.

```sh title="Terminal"
npx tinfra test session.test.ts --only=admin,scratch
```

```text title="Output"
[start] Starting resources
[success] Ready: no resources
…
      Tests  2 passed (2)
```

A test that uses a binding you left out fails with `The host did not acquire: inventory, api; add them to its names`. Check the names its callback destructures and the `--only` list.

## How Tinfra infers what a test uses

`tinfra test` reads the test files before it starts anything. It starts the bindings their callbacks destructure, plus their dependencies. `--only` overrides that selection.

Inference is on by default. To opt out, add `.testing({ inferNeeds: false })` after `tinfra` in the config: `tinfra test` then starts every binding, unless `--only` selects a subset, without reading the test files, and a test gets a binding by calling `await use(name)`.

Because Tinfra reads the source without running it, your tests have to be written in a form it can analyze:

- Import `vitest`, `nodeTest` or `bunTest` by name from its `tinfra/…` entry, and register tests in the test file with `const test = t.test(vitest)` or `t.test(vitest)(…)`.
- Pass each callback inline and destructure its first parameter, with no rest element or computed name.
- Only direct calls, `.only` and `.skip` are analyzed.
- Don't reuse the name `test` for another variable or parameter in that file.

A callback that destructures only `use` acquires bindings while it runs. Inference covers tests only: a value in `tinfra.config.ts` that depends on another binding still names it in its own `needs`.

## Use Tinfra in a monorepo

Keep one `tinfra.config.ts` at the root and give each service its package directory as `cwd`, so its command runs from that package. `npx tinfra add services/api` adds a binding for that folder, named after it. Run `tinfra` from the directory that holds the config, and use `--only=api` to start one service with its dependencies. See [polyglot services](/recipes/polyglot-services).

## Add a database and a cache

Chain one `bind` per resource. `docker()` is what starts the containers, so register it first, and have Docker running. Tinfra owns these containers and removes them when the run ends.

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { postgres, redis } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra.use(docker()).bind('db', postgres()).bind('cache', redis());
```

If the database already runs somewhere, bind its URL with `external` instead. You keep ownership: Tinfra starts and stops nothing, so there is no `docker()`. The check below is your code, and it stops the run when the URL is missing:

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL to the database the tests use');

export default tinfra.bind('db', external({ url }));
```

## Attach two clients to one service

You can add a second client without changing callers of the first one. This script uses the `server.ts` from the start of the guide. The primary client reads the inventory URL. A named client checks the health route on the same server.

```ts title="clients.ts"
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';

function reader(path: string) {
  return Object.assign(
    async ({ url }: Readonly<Record<string, string>>) => ({
      async read(signal: AbortSignal) {
        const response = await fetch(new URL(path, url), { signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      },
    }),
    { endpoint: { protocol: 'http' } as const },
  );
}

const api = service({
  command: [process.execPath, 'server.ts'],
  listen: { env: 'PORT' },
  env: { INVENTORY_URL: 'http://localhost:4000' },
  ready: { type: 'tcp' },
  endpoints: { url: { protocol: 'http' } },
});

const project = tinfra.bind('api', api, {
  client: reader('/'),
  clients: { health: reader('/health') },
});

await project.run({ needs: ['api'] }, async ({ api }, { signal }) => {
  console.log(await api.client.read(signal));
  console.log(await api.clients.health.read(signal));
});
```

Run `node clients.ts` from the directory with `server.ts`:

```text title="Output"
http://localhost:4000
ok
```

The factory declares the protocol it needs. Without a `name`, it asks for `url`, not the first endpoint in the [container](/reference/container-options#name-the-endpoints). For a different endpoint, set `endpoint: { protocol: 'http', name: 'admin' }` and read `admin` instead of `url` in the factory. The name `health` is just how tests select the client. If you declare only `clients`, there is no `api.client`.

When replacing the service with `project.with`, tell Tinfra which protocol the borrowed address supports: `external({ url }, { endpoints: { url: { protocol: 'http' } } })`. A string alone is still fine for a test that just reads it. Neither the URL scheme nor a TCP check proves which protocol a client can use.

## Give cleanup more time

By default, Tinfra has 60 seconds to release everything a session owns. If your services need more time to shut down, set `cleanupTimeoutMs` on that project:

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { docker } from 'tinfra/engines';
import { postgres, redis } from 'tinfra/resources';

export default tinfra
  .configure({ cleanupTimeoutMs: 90_000 })
  .use(docker())
  .bind('db', postgres())
  .bind('cache', redis());
```

The database and cache share those 90 seconds. If Tinfra cannot confirm cleanup in time, the run fails and names what it couldn't release. Projects built separately from `tinfra` keep the default.

Use a whole number from 1 to 2,147,478,647 milliseconds. `project.test` gives the runner's `afterAll` hook an extra 5 seconds to report a cleanup failure. This doesn't extend a test's own timeout. If a test releases a private copy before it returns, allow time for that in the test itself.

## Optional: reuse a step with `pipe`

You don't need `pipe` to declare resources. It is useful when you want to define a step once, as a function, and apply it in a chain: `project.pipe(fn)` returns `fn(project)`. This config is equivalent to `.bind('db', postgres()).bind('cache', redis())`:

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { postgres, redis } from 'tinfra/resources';
import { docker } from 'tinfra/engines';

export default tinfra
  .use(docker())
  .bind('db', postgres())
  .pipe((project) => project.bind('cache', redis()));
```

## Optional: fail the run when a simulator was not used

If you replace a dependency with a simulator and the redirect to it stops working, your tests may still pass while the application talks to something else, or to nothing. `expect` makes such a run fail.

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';

export default tinfra.bind(
  'discord',
  service({ command: ['node', 'simulator.js'], ready: { type: 'http', path: '/health' } }),
  {
    expect: {
      // Here the simulator lists what it received at /requests.
      used: async ({ url }) => (await (await fetch(`${url}/requests`)).json()).length > 0,
      reason: 'the Core never reached the simulator',
    },
  },
);
```

With a test that never reaches the simulator, the test passes and the run exits with status 1:

```text title="Output"
      Tests  1 passed (1)
…
[error] Binding "discord" was expected to be used during the session, but it was not: the Core never reached the simulator
```

Tinfra passes the resource's outputs to `used` and calls it once, after the tests and before it releases the resource. A passing check means the simulator recorded at least one request, not that the requests were correct. The rules:

| Case                                                                                  | Result                                                                                    |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| The binding was not started in this run                                               | No check                                                                                  |
| A test already failed                                                                 | No check; only the test failure is reported                                               |
| `used` returns `false` or throws                                                      | The run fails; a thrown error is shown as the cause                                       |
| `used` has not settled within `expect.timeoutMs` (positive integer, 30000 by default) | Counts as not verified                                                                    |
| `start()` or `runtime.session()` instead of `tinfra test`                             | The check runs at close. On a manual session, `session.close({ failed: true })` skips it. |

Outputs are never printed. `expect` cannot be combined with `isolate`, `fresh` or a dependency on one of them.

Next: [use `node:test` or `bun:test`, or a plain script](/guides/runners).
