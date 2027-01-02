---
'tinfra': minor
---

Breaking: `check.concurrency`, from `tinfra/checks`, replaces `atOnce`. It runs two operations in both orders, then at the same time, and fails when what they leave matches neither order.

```ts
import { check } from 'tinfra/checks';

await check.concurrency({
  given: ({ id }) => createTeam(id, ['ana', 'bo']),
  run: {
    ana: ({ data, signal }) => api.leave({ path: { team: data.id, member: 'ana' } }, { signal }),
    bo: ({ data, signal }) => api.leave({ path: { team: data.id, member: 'bo' } }, { signal }),
  },
  read: ({ data }) => membersOf(data.id),
  verify: ({ state }) => state.length > 0,
});
```

| Before (`atOnce`)                    | Now                                                                     |
| ------------------------------------ | ----------------------------------------------------------------------- |
| `given(id)`                          | `given({ id })`                                                         |
| `run.name(id, data)`                 | `run.name({ id, data, signal })`                                        |
| `read(id, data)`                     | `read({ id, data, results })`                                           |
| `tries`                              | `attempts`                                                              |
| throwing to say that it was refused  | return the response; a thrown error that is not a response is a failure |
| `allowCrashes`                       | gone: a crash always fails                                              |
| a refused operation was sent again   | nothing is sent again; to test your retries, put them inside `run.name` |
| `neither_order`, `operation_crashed` | `CheckError`, with the reason in `report.violations`                    |

`AtOnceScenario` is gone and no type replaces it. Write the scenario inside the call, where its types are inferred.

To send the same operation twice, use `check.idempotency`.
