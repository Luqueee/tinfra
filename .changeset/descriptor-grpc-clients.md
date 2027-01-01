---
'tinfra': minor
---

gRPC clients now work from the service descriptor, like HTTP clients.

- `grpc.client({ baseUrl, security, service })` gives one operation per method, by its local name. `services: { users, billing }` shares one channel. `grpc.bind(Service, { security })` is the client of a resource. Each test gets its own view of it on one shared channel: its pending calls and streams end as cancelled when the test ends.
- `grpc.status` names the codes. Results and the `done` of a stream have `expectCode(code)`, and `endedBy` says if your signal (`'caller'`) or your timeout (`'deadline'`) ended the call.
- Trailers are only the ones the client received. A `RESOURCE_EXHAUSTED` that the client makes itself, for a reply over its size limit, has none.
- Reading a stream that failed now throws `StreamCallError` also when you start reading after the failure. Leaving a `for await` loop early cancels the call.

The generated modules import `@bufbuild/protobuf`: declare it and `@grpc/grpc-js` as dependencies of your own project (`@bufbuild/protobuf` at the release that `tinfra` uses). Without it, pnpm cannot load or type-check `.tinfra/project.mjs`.

Breaking: `tinfra generate` for a descriptor source writes JavaScript (`index.js` and `index.d.ts`), not `client.ts`. Your code no longer needs a build step, and there is no generated `createClient`.

To migrate: delete the generated folder of each descriptor binding, for example `.tinfra/api`, and generate again; `tinfra generate` refuses the files of the earlier generator. Remove the import of `createClient` from the configuration, declare `endpoints: { url: { protocol: 'grpc' } }` on the resource, and use `client: grpc.bindGenerated({ service: 'package.Service', security })`. Import `project` from `.tinfra/project.mjs` in tests. Calls change from `api.client['package.Service'].get` to `api.client.get`. Outside a project, import `contract` from the generated `index.js` and pass `contract['package.Service']` to `grpc.client`.
