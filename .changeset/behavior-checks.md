---
'tinfra': minor
---

Breaking: the new entry `tinfra/checks` replaces `net.survives`, `Fragile` and the `sweep` of `tinfra/vitest`.

- `check.resilience` runs your call once with nothing broken and then under each fault. With `retryOnce`, the client must end with an accepted answer.
- `check.idempotency` sends the same intent once, twice in a row and twice at once.
- `check.eventually` repeats an assertion until it holds, or keeps holding, before a deadline.
- `check.sweep(async (step) => { ... })` runs every step and rejects at the end naming the ones that failed. There is no `finish()` to forget.

`verify` takes a boolean or assertions, sync or async. Unless everything it planned passed, a check rejects with `CheckError`; its `report` says what failed, what a fault excused and what did not run. `check.eventually` has no report and rejects with the code `expectation_failed`. A scenario that cannot be judged rejects with `scenario_failed`, and a cancelled one with the reason of its `signal`; if something could not be released as well, with an `AggregateError` whose `cause` is that reason.

```ts
import { check } from 'tinfra/checks';
import { http } from 'tinfra/protocols';

await check.resilience({
  faults: http.faults(net, { when: (request, { id }) => request.headers['x-order'] === id }),
  run: ({ id }) => checkout(id),
  read: ({ id }) => invoicesFor(id),
  retryOnce: (attempt) => attempt.kind === 'response' && attempt.result.status === 502,
  verify: ({ state }) => state === 1,
});
```

To migrate from `net.survives({ example, variants, given, run, check, changes, seed })`:

| Before                                 | Now                                                              |
| -------------------------------------- | ---------------------------------------------------------------- |
| `example`                              | `input`                                                          |
| `variants`                             | `cases`, which replaces `input`: add the `example` as one more   |
| `given(id, data)`                      | `given({ id, input })`                                           |
| `run(id, data)`                        | `run({ id, data })`                                              |
| `check(id, data)`                      | `read({ id, data })` and `verify({ state })`                     |
| `changes` and `seed`                   | `vary: { count, seed }`; nothing is varied without it            |
| two clients at once, `allowCrashes`    | `check.idempotency` with the same `run`; a crash always fails it |
| trying again until `patience` runs out | `retryOnce`, and `check.eventually` inside `verify`              |
| `Fragile`, `report.broken`             | `CheckError`, `report.violations`                                |

A project can cap its checks with `tinfra.configure({ limits })`, and a binding with `bind(name, resource, { limits })`. Project limits apply to a check that uses a fault of the project or gets the `signal` of its test. A fault on a borrowed resource needs `allow: { faults: ['createInvoice'] }` on its binding, with the operation names of its HTTP client.
