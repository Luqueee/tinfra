---
'tinfra': minor
'@tinfra/kit': minor
'@tinfra/workspaces': minor
---

Every error that Tinfra exports now extends `TinfraError` and has a `code`: HTTP, gRPC, database, Compose, contract and import errors, and `NestletCapabilityError`.

Recognize them with `is`, which also works when two copies of Tinfra are installed and never throws:

```ts
if (HttpStatusError.is(error)) console.log(error.response.status);
else if (TinfraError.is(error)) console.log(error.code, error.message);
```

`TinfraError.is` gives you `code` and `message`. To read the data of one kind of error, ask its class.

Breaking:

- All codes are `snake_case`. `ComponentError` and `ProjectError` codes change `-` to `_` (`lock-drift` is now `lock_drift`, `answer-required` is `answer_required`). `SourceError` codes are lower case (`ROUTE_NOT_FOUND` is now `route_not_found`). The findings of `validate()` are not errors and keep their codes.
- `GrpcStatusError.code` is now `'grpc_status'`. The gRPC status is `error.status.code` and `error.status.message`.
- `ComposeError.diagnostics` is now `issues`, and each one is `{ message, path }`: `path` is `[service, key]`, or `[key]` outside a service. An invalid port is named by its position and no longer quoted.
