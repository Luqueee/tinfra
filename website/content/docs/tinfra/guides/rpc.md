---
title: Call a gRPC method
seoTitle: 'Test a gRPC service from TypeScript | Tinfra'
description: Call gRPC methods from TypeScript with a protobuf descriptor, assert on status codes, read streams and set deadlines.
group: Guides
order: 60
---

Start a gRPC service from your project and call it with types taken from its protobuf descriptor. The client needs no change to the server, is built on grpc-js and is separate from the HTTP contract client.

## Before you start

You need Node.js 24. No Docker. Your project must declare two packages of its own next to `tinfra`: `@grpc/grpc-js`, the transport, and `@bufbuild/protobuf`, which the generated code imports. Install the same Protobuf runtime and generator releases that Tinfra uses, because different releases can produce incompatible descriptor types, even within the same major version. In an empty directory, in a POSIX shell:

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install -D tinfra @tinfra/cli vitest@5 @grpc/grpc-js@1.14.3 @bufbuild/buf
protobuf=$(node -p "require('./node_modules/tinfra/package.json').dependencies['@bufbuild/protobuf']")
npm install -D --save-exact "@bufbuild/protobuf@$protobuf" "@bufbuild/protoc-gen-es@$protobuf"
```

## Make a first typed call

Save the description of the service:

```proto title="proto/example.proto"
syntax = "proto3";

package example.v1;

service ExampleService {
  rpc Get(GetRequest) returns (Item);
  rpc Watch(GetRequest) returns (stream Item);
}

message GetRequest {
  string id = 1;
}

message Item {
  string id = 1;
  string name = 2;
}
```

Generate its descriptor:

```yaml title="buf.gen.yaml"
version: v2
plugins:
  - local: protoc-gen-es
    out: gen
```

```sh title="Terminal"
npx buf generate proto
```

The command prints nothing and writes `gen/example_pb.js` with its types. Run it again whenever the `.proto` file changes; the client uses the generated descriptor, not the `.proto` file.

If you don't have the service yet, this one uses `grpc.serve`, which listens on `127.0.0.1`:

```js title="server.js"
import { GrpcStatusError, grpc } from 'tinfra/protocols';
import { ExampleService } from './gen/example_pb.js';

const server = await grpc.serve(
  [
    grpc.handle(ExampleService.method.get, ({ id }) => {
      if (id !== '123') throw new GrpcStatusError(grpc.status.NOT_FOUND, 'no such item');
      return { id, name: 'Ana' };
    }),
    grpc.handle(ExampleService.method.watch, async ({ id }, stream) => {
      await stream.send({ id, name: 'Ana' });
      await stream.send({ id, name: 'Ana Maria' });
    }),
  ],
  { port: Number(process.env.PORT ?? 50051) },
);
console.log(server.address);
```

The project starts that server, gives it a free port in `PORT`, and binds a client of the service to it with `grpc.bind`. The endpoint must say that it speaks gRPC, and `security` is always explicit:

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { grpc } from 'tinfra/protocols';
import { service } from 'tinfra/resources';
import { ExampleService } from './gen/example_pb.js';

export default tinfra.bind(
  'api',
  service({
    command: [process.execPath, 'server.js'],
    listen: { env: 'PORT' },
    ready: { type: 'tcp' },
    endpoints: { url: { protocol: 'grpc' } },
  }),
  { client: grpc.bind(ExampleService, { security: { kind: 'insecure' } }) },
);
```

A test that destructures `api` receives `api.client` with every method by its local name:

```ts title="items.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('gets an item', async ({ api }) => {
  const item = await api.client.get.call({ id: '123' });
  expect(item.name).toBe('Ana');
});
```

```sh title="Terminal"
npx tinfra test items.test.ts
```

Expect one passing test. `call` resolves to the decoded response and throws `UnaryCallError` when the call fails.

## Choose how to get a client

### Bind a descriptor in a project

That is what the project above does. Its services share one channel per worker, and every test gets its own view of the client: when the test ends, its pending calls and streams end as if you had cancelled them, and the other tests keep theirs.

### Call a running server with `grpc.client`

Without a project, give `grpc.client` the address of a server you started yourself. Run `node server.js`, wait for `http://127.0.0.1:50051` to appear, and run this script in a second terminal:

```js title="get.js"
import { grpc } from 'tinfra/protocols';
import { ExampleService } from './gen/example_pb.js';

await using client = grpc.client({
  baseUrl: 'http://127.0.0.1:50051',
  security: { kind: 'insecure' },
  service: ExampleService,
});

console.log(await client.get.call({ id: '123' }));
```

```sh title="Terminal"
node get.js
```

```text title="Output"
{ '$typeName': 'example.v1.Item', id: '123', name: 'Ana' }
```

`await using` closes the channel when the script leaves its scope; otherwise call `await client[Symbol.asyncDispose]()`.

To reach several services over one channel, pass them under names of your choice, as in `services: { users: UserService, billing: BillingService }`, and call `client.users.get`. Without `service` or `services`, `client.bind(ExampleService.method.get)` gives the operations of one method.

Choose how the client connects:

| Connection                        | Options                                                                                            |
| --------------------------------- | -------------------------------------------------------------------------------------------------- |
| Plain text, trusted endpoint only | `baseUrl: 'http://…'`, `security: { kind: 'insecure' }`                                            |
| TLS                               | `baseUrl: 'https://…'`, `security: { kind: 'tls', ca?, cert?, key? }`                              |
| Unix socket, local POSIX service  | `socketPath: '/run/user/1000/service.sock'` instead of `baseUrl`, `security: { kind: 'insecure' }` |

A client `cert` and `key` must be given together. Credentials in the URL are rejected. A `socketPath` must be absolute, has no TLS and no TCP fallback, and does not work on Windows; file permissions control who can connect. If the connection fails, check that the service is up and that the URL scheme matches the security kind.

### Generate the descriptors with Tinfra

If you would rather not keep generated code in your repository, name a compiled descriptor set as the binding's `source` and use `grpc.bindGenerated({ service: 'example.v1.ExampleService', security })`. `tinfra generate` writes the descriptors, and tests import `project` from `.tinfra/project.mjs` to get the typed client. [Generate a contract](/guides/generation#import-an-openapi-or-protobuf-file) shows the whole run.

## Assert on a status

Use `result` when the status is what you are testing. It does not throw on a failed call, and returns the status, headers and trailers. `grpc.status` names the codes, and `expectCode` asserts one or throws naming both. Add this to `items.test.ts`, and import `grpc` from `tinfra/protocols`:

```ts title="items.test.ts"
test('reports an unknown item', async ({ api }) => {
  const result = await api.client.get.result({ id: 'missing' });
  result.expectCode(grpc.status.NOT_FOUND);
  expect(result.status.message).toBe('no such item');
});
```

`expectCode(grpc.status.OK)` also requires a decoded message, and types it as `data`. A failed result has an `error`; it can still hold decoded data, and a decoding failure is reported separately in `decodeError`.

## Read a stream

Server, client and bidirectional streaming methods have `open` instead of `call` and `result`. A server stream is read with `for await`, and `done` settles with the final status, which takes `expectCode` too:

```ts title="items.test.ts"
test('follows the changes of an item', async ({ api }) => {
  await using stream = api.client.watch.open({ id: '123' });
  const names: string[] = [];
  for await (const item of stream) names.push(item.name);
  expect(names).toEqual(['Ana', 'Ana Maria']);
  (await stream.done).expectCode(grpc.status.OK);
});
```

Reading a stream that ends with a status other than `OK` throws `StreamCallError`, unless you cancelled it. Leaving the loop early or calling `cancel()` cancels the call. On a client stream, `send` the messages and `finish()` returns the response; on a bidirectional stream, `send`, read the replies and `end()` your side.

## Set deadlines and cancel

Calls and streams accept `timeoutMs`, a deadline for the whole call, `signal` to cancel it, and `metadata`. Metadata maps each key to an array of strings, or an array of bytes for keys that end in `-bin`. Tinfra never retries a call. The `endedBy` of a result, or of the `done` of a stream, says whether your side ended it:

```ts title="items.test.ts"
test('records who ended the call', async ({ api }) => {
  const controller = new AbortController();
  controller.abort();
  const result = await api.client.get.result({ id: '123' }, { signal: controller.signal });
  expect(result.endedBy).toBe('caller');
});
```

`endedBy` is `'caller'` when your signal or `cancel()` ended the call and `'deadline'` when its `timeoutMs` ran out. It is not set when the server answered, also with `CANCELLED` or `DEADLINE_EXCEEDED`, or when the connection failed.

Tinfra has no Kafka, MQTT or WebSocket client, and a Redis resource URL is not a generated protocol client. Use the protocol's own library for these; Tinfra can still [start and stop the server](/guides/resources).
