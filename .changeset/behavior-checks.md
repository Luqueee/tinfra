---
'tinfra': minor
---

Breaking: the new entry `tinfra/checks` replaces `net.survives`, `Fragile` and the `sweep` of `tinfra/vitest`.

- `check.resilience` runs your call once with nothing broken and then under each fault. With `retryOnce`, the client must end with an accepted answer.
- `check.idempotency` sends the same intent once, twice in a row and twice at once.
- `check.eventually` repeats an assertion until it holds, or keeps holding, before a deadline.
- `check.sweep(async (step) => { ... })` runs every step and rejects at the end naming the ones that failed. There is no `finish()` to forget.

`verify` takes a boolean or assertions, sync or async. Every check rejects with `CheckError` unless everything it planned passed; its `report` says what failed, what a fault excused and what did not run.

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

A project can cap its checks with `tinfra.configure({ limits })`, and a binding with `bind(name, resource, { limits })`. A fault on a borrowed resource needs `allow: { faults: ['createInvoice'] }` on its binding, with the operation names of its HTTP client.
