---
title: Call a gRPC method
seoTitle: 'Test a gRPC service from TypeScript | Tinfra'
description: Call a method of a running gRPC service from TypeScript with its protobuf descriptor and inspect the status when it fails.
group: Guides
order: 60
---

`grpc.client` calls a gRPC service without any change to the server. It takes the method definitions from a descriptor that you generate from the `.proto` file. It is built on grpc-js and is separate from the HTTP contract client.

## Before you start

- A gRPC service and its `.proto` file. The steps use this one:

```proto title="proto/example.proto"
syntax = "proto3";

package example.v1;

service ExampleService {
  rpc Get(GetRequest) returns (Item);
}

message GetRequest {
  string id = 1;
}

message Item {
  string id = 1;
  string name = 2;
}
```

- Node.js 24 and `"type": "module"` in `package.json`. Install the same Protobuf runtime and generator releases that Tinfra uses, because different releases can produce incompatible descriptor types, even within the same major version. The commands below read that version from the installed `tinfra` package. In a POSIX shell:

```sh title="Terminal"
npm install -D tinfra @grpc/grpc-js@1.14.3 @bufbuild/buf
protobuf=$(node -p "require('./node_modules/tinfra/package.json').dependencies['@bufbuild/protobuf']")
npm install -D --save-exact "@bufbuild/protobuf@$protobuf" "@bufbuild/protoc-gen-es@$protobuf"
```

## Generate the descriptor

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

## Start a service

If you already have a service to call, skip this step and use its address. Otherwise, the following script uses `grpc.serve` to answer the method on `127.0.0.1`:

```js title="server.js"
import { GrpcStatusError, grpc } from 'tinfra';
import { ExampleService } from './gen/example_pb.js';

const server = await grpc.serve(
  [
    grpc.handle(ExampleService.method.get, ({ id }) => {
      if (id !== '123') throw new GrpcStatusError(5, 'no such item');
      return { id, name: 'Ana' };
    }),
  ],
  { port: Number(process.env.PORT ?? 50051) },
);
console.log(server.address);
```

```sh title="Terminal"
node server.js
```

## Call the method

Wait for `http://127.0.0.1:50051` to appear. Leave the service running, since the client does not start it, and run this client in a second terminal:

```js title="get.js"
import { grpc } from 'tinfra';
import { ExampleService } from './gen/example_pb.js';

await using client = grpc.client({
  baseUrl: 'http://127.0.0.1:50051',
  security: { kind: 'insecure' },
});

const method = client.bind(ExampleService.method.get);
const response = await method.call({ id: '123' }, { timeoutMs: 5000 });
console.log(response);
```

```sh title="Terminal"
node get.js
```

The service answers with item `123`:

```text title="Output"
{ '$typeName': 'example.v1.Item', id: '123', name: 'Ana' }
```

`call` resolves to the decoded response and throws `UnaryCallError` when the call fails. `await using` disposes the client when the script leaves its scope. If you don't use it, call `await client[Symbol.asyncDispose]()` yourself.

## Inspect a failure

Use `result` when the status is what you want to assert on. It returns the status, headers and trailers even when the call fails, instead of throwing. Add this to `get.js`:

```js title="get.js"
const result = await method.result(
  { id: 'missing' },
  { timeoutMs: 5000, metadata: { authorization: ['Bearer example'] } },
);
console.log(result.status);
```

```text title="Output"
{ code: 5, message: 'no such item' }
```

A failed result has an `error`. It can still hold decoded data, and a decoding failure is reported separately in `decodeError`. Metadata maps each key to an array of strings, or an array of bytes for keys that end in `-bin`. Pass `signal` to cancel a call.

## Choose the transport

| Connection                        | Options                                                                                            |
| --------------------------------- | -------------------------------------------------------------------------------------------------- |
| Plain text, trusted endpoint only | `baseUrl: 'http://…'`, `security: { kind: 'insecure' }`                                            |
| TLS                               | `baseUrl: 'https://…'`, `security: { kind: 'tls', ca?, cert?, key? }`                              |
| Unix socket, local POSIX service  | `socketPath: '/run/user/1000/service.sock'` instead of `baseUrl`, `security: { kind: 'insecure' }` |

A client `cert` and `key` must be given together. Credentials in the URL are rejected. A `socketPath` must be absolute, has no TLS and no TCP fallback, and does not work on Windows; file permissions control who can connect.

If the connection fails, check that the service is up and that the URL scheme matches the security kind. With TLS, check the certificate and key pair; with a Unix socket, check its permissions.

## Streaming and generated clients

Client, server and bidirectional streaming methods bind the same way and use `open` instead of `call`; see [ADR 0019](https://github.com/Luqueee/tinfra/blob/v{{tinfraVersion}}/docs/decisions/0019-grpc-streaming-clients.md). Deadlines, cancellation, metadata and disposal work as they do for unary calls.

The client above connects to a service that is already running. If you want Tinfra to start the service in a test and give you a typed client for it, use the compiled descriptor set as a [project source](/docs/tinfra/guides/generation#import-an-openapi-or-protobuf-file).

Tinfra has no Kafka, MQTT or WebSocket client, and a Redis resource URL is not a generated protocol client. Use the protocol's own library for these; Tinfra can still [start and stop the server](/docs/tinfra/guides/resources).
