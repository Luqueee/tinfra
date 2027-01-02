# http

A service tested through a manual contract, with no code generation.

- `tinfra.config.ts` holds everything but the tests: the contract (validators from Zod; any Standard Schema library works) and the service, bound with `{ client: http.bind(contract) }` so the test receives `api.client`, aimed at the service and typed by the contract.
- `users.test.ts` binds Vitest with `t.test(vitest)` and calls the operations. `client.getUser.call` returns validated data; `client.getUser.result` keeps a declared failure as data, and `expectStatus` narrows it to one status.
- The service is `../servers/users.ts`.

```sh
bun run example:http   # at the repository root
```
