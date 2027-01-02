# grpc

A gRPC service called through its protobuf descriptor.

- `tinfra.config.ts` starts the service, names `greeter.binpb` (the compiled `greeter.proto`) as its `source` and binds `{ client: grpc.bindGenerated(...) }`.
- `tinfra generate` writes the descriptor modules under `.tinfra/`, which git ignores, and `.tinfra/project.mjs`.
- `greeter.test.ts` imports `project` from that file, so `api.client` is typed. `client.greet.call` returns the decoded reply; `client.greet.result` keeps a failed status, and `expectCode` asserts it.
- `server.ts` is the service, served with `grpc.serve`. It runs under Node, so it imports the generated descriptor as `#greeter` (see `package.json`).
- A project of your own declares `@bufbuild/protobuf`, which the generated code imports, and `@grpc/grpc-js`.

```sh
bun run example:grpc   # at the repository root; generates, then tests
```

After changing `greeter.proto`, build the descriptor set again from this folder, with `protoc` on the `PATH`:

```sh
protoc --include_imports --descriptor_set_out=greeter.binpb greeter.proto
```
