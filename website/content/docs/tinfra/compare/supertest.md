---
title: 'Tinfra and Supertest'
description: 'Choose between calling an in-process Node.js app and testing services that run as their own processes.'
group: Compare
order: 320
seoTitle: 'Tinfra vs Supertest | Tinfra'
---

If you can import a Node.js application into the test process, [Supertest](https://github.com/forwardemail/supertest) (7.3.2) can send requests to its `http.Server` or request handler and check the response. It binds the application to a temporary port when necessary.

Tinfra manages the processes and other resources a test depends on. You can use it with Supertest or send requests to a separately running service and write assertions with your test runner.

For an importable application, the Supertest setup is smaller. Try this example in an empty directory:

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev vitest@5 supertest @types/supertest
```

```ts title="supertest.test.ts"
import { createServer } from 'node:http';
import request from 'supertest';
import { test } from 'vitest';

const app = createServer((_, response) => response.end('ok'));

test('answers ok', async () => {
  await request(app).get('/').expect(200, 'ok');
});
```

```sh title="Terminal"
npx vitest run supertest.test.ts
```

|                        | Supertest                                                 | Tinfra                                  |
| ---------------------- | --------------------------------------------------------- | --------------------------------------- |
| Target                 | A Node.js server or handler in the test process, or a URL | A process, container or URL             |
| Setup                  | Import the app                                            | Declare a project                       |
| Databases and services | Not managed                                               | Managed, with isolation                 |
| Other languages        | Only by URL                                               | Started from a command                  |
| Assertions             | Chained `expect`                                          | Your runner's, plus contract validation |
| Network faults         | No                                                        | `network()` (preview)                   |

When an imported application needs a database, Tinfra can start it and provide a client to prepare the data. Supertest can still make the HTTP assertions against the application in the test process.

Use Tinfra's [`service`](/docs/tinfra/recipes/existing-rest-api) when the test needs to exercise the application's production start command or when the application runs in a language other than JavaScript.
