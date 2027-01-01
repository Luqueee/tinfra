---
'tinfra': minor
'@tinfra/workspaces': patch
---

HTTP clients are now built around operations: `client.getUser.call({ path: { id } })`, with `.result()` for any declared status and `.exchange()` to inspect the response and whether the request and the response were valid. Before, it was `client.call('getUser', { id })`.

- Declare contracts with `http.define`, using `{id}` in paths, `input: { path, query, headers, body }` and `responses` by status.
- `createHttpClient` and `defineHttpContract` are gone. Use `http.client({ baseUrl, contract })`. The type `HttpRawResult` is now `HttpExchange`, from `tinfra/protocols`.
- To give a bound resource a typed client, write `{ client: http.bind(contract) }` instead of `{ contract }`. The resource must declare the endpoint: `endpoints: { url: { protocol: 'http' } }`. `contract` still takes generated contracts.
- A response with a schema must have a JSON content type. The old single `response` did not check it. For another type, use `http.transport(client).get(path)`.
- Generate your HTTP clients again.
- A response that cannot be parsed no longer carries its text in the error. Read it with `exchange`.

`workspaces()` resources now declare their `url` as an HTTP endpoint.
