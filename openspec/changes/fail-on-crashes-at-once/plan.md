# Fail when the application crashes at once

Status: approved on 2026-12-29. The maintainer approved the five recommendations.

## Scope and decisions

Today a status of 500 or more is a refusal like any other for `atOnce()`. If refusing that operation leaves what one of the orders leaves, the test passes and says nothing. Decision 4 of `add-at-once` accepted that cost on purpose: failing would also report applications that crash on a conflict and work when asked again.

Using `atOnce` in a real project showed the cost. Two people edited a counter at the same time, the loser got 500 instead of the 400 that both orders give, and the test passed with 39 of these in 100 attempts. We found it only by reading the log of the service. After the fix the same test was as green as before, so it proved nothing.

### What we measured

All pairs run until now, with 100 to 300 attempts each. The numbers come from the replies or from the log of the service.

| Pairs                  | Run | Pairs with a 5xx | A 5xx that the application gives on purpose |
| ---------------------- | --- | ---------------- | ------------------------------------------- |
| Vikunja 2.9.1          | 12  | 2                | 0                                           |
| `api-db`, first group  | 11  | 0                | 0                                           |
| `api-db`, second group | 10  | 1                | 0                                           |
| Total                  | 33  | 3                | 0                                           |

| Pair                              | 5xx in the attempts | What it is                                                                   | Today  |
| --------------------------------- | ------------------- | ---------------------------------------------------------------------------- | ------ |
| `counter-source-vs-id` (`api-db`) | 39 of 100           | 500 instead of 400: a check runs before the lock                             | passes |
| `project-cycle` (Vikunja)         | 289 and 298 of 300  | 500 instead of 412: same kind of defect                                      | passes |
| `same-identifier` (Vikunja)       | 237 and 255 of 300  | a database deadlock, beside a worse defect: two projects share an identifier | fails  |

The case that decision 4 protects, an application that answers 500 on a conflict by design, did not appear. 33 pairs of two projects are not a rate.

### Options

| Option                                                 | `counter-source-vs-id`, `project-cycle` | `same-identifier` | The other 30 | Cost                                                                                          |
| ------------------------------------------------------ | --------------------------------------- | ----------------- | ------------ | --------------------------------------------------------------------------------------------- |
| A. Keep it                                             | pass, nobody knows                      | fails             | no change    | A server error stays hidden.                                                                  |
| B. Always fail                                         | fail                                    | fails             | no change    | An application that crashes on a conflict by design cannot use `atOnce`.                      |
| C. Warn and pass                                       | pass, with a warning                    | fails             | no change    | Needs new API or output that depends on the runner. Few people read warnings of a green test. |
| D. Fail, unless the scenario says `allowCrashes: true` | fail                                    | fails             | no change    | One new optional field.                                                                       |

### Decisions

1. **Which option.** Recommended: D. A 5xx says that the application did not expect what happened. Who expects it can write it down, and the test then says so to the next reader.
2. **Finish the attempts before failing for a crash.** Recommended: yes. In `same-identifier` the crash happens in 79% to 85% of the attempts and the duplicate in 15% to 21%. Stopping at the first crash would hide the worse defect behind the smaller one. So `atOnce` remembers the crashes and goes on; a result that neither order leaves still stops at once and wins. The message can then say how often it happened: `39 of 100 attempts`. It costs the seconds that a passing test costs today.
3. **An operation that throws.** Recommended: read it as `survives` already does for its small changes. A `TypeError` is a crash, because `fetch` throws it when the connection closes without an answer. An error whose `response` is a `Response`, as `HttpStatusError` of the typed client, counts by its status. Any other error stays a refusal: `atOnce` cannot know what it means, and the message shows it only when the attempt breaks. Clients with their own kind of response, such as axios, are in this last group: the guide must say to return the `Response` or its status will not be seen.
4. **An operation that crashes in one of the orders,** without sending anything at once. Recommended: fail before trying, with the same error, and say in which order. It is a defect that needs no concurrency, and if it counted as normal it would hide every crash at once. With `allowCrashes` it stays a refusal. A crash in both orders keeps today's `scenario_failed`: in our use that was always a mistake in the preparation, and the message already helped.
5. **`survives`.** Recommended: the same rule for `twice at once`, in a separate change. `survives` already fails for a 5xx in a small change, but `twice at once` breaks no call and lets a 5xx pass, so the two halves of one function disagree. Attempts with a broken call must keep today's rule: an application may answer 503 when the bank is down. It is separate because nobody has measured how many scenarios it would turn red.

### Design

```ts
await atOnce({
  given: (id) => createCounter(id),
  run: { 'change source': changeSource, 'change identifier': changeIdentifier },
  read: readCounter,
  // allowCrashes: true, when a 5xx on a conflict is expected
});
```

```text
Sent at once, `change source` answered 500 in 39 of 100 attempts. What they left is right, but the application crashed.
If you expect this, set `allowCrashes: true`.
```

- **Public API:** the optional field `allowCrashes` of `AtOnceScenario`, `false` by default, and the error code `operation_crashed`. `neither_order` would be false here: an order does explain the result. `atOnce` still resolves without a value, and there is no report type.
- **The retry stays.** It decides whether the result is right. It no longer decides whether a 5xx matters.
- **What is not shown stays the same:** no headers, addresses or bodies.
- **It turns green tests red,** also in a minor version. `atOnce` is a preview, so the policy allows it. The changeset must say it first, and name the field.

### Risks and limits

- A proxy or a container that answers 502 or 503 because the machine is busy makes the test fail. That is not a race. It did not happen in the 33 pairs.
- A 4xx that is wrong, for example 404 instead of 409, still counts as a refusal.
- A test that already accepts crashes needs one more line.

### Out of scope

- A summary of a passing test: attempts, refusals and results. Option D does not need it, because the only thing that nobody could see now fails.
- `survives`, as said in decision 5.

## Phase 1: Fail for a crash

**Contracts:** `allowCrashes` and `operation_crashed`, in `protocols/at-once` and the public API report.

**Tests:** in `packages/tinfra/test/protocols/at-once/`, against small applications, each defect beside its corrected version.

- [x] 1.1 Record the answers to the five decisions here.
- [x] 1.2 Tell a crash from a refusal in `perform.ts`, also when the operation throws.
- [x] 1.3 Count the crashes of all attempts, let `neither_order` win, and fail with the count at the end.
- [x] 1.4 Fail before trying when one order crashes, and keep `scenario_failed` when both do.
- [x] 1.5 `allowCrashes` gives back today's behavior.
- [x] 1.6 Update the README, the guide, the API report and the changeset; run `bun run verify:fast`, `bun run verify:docs` and `bun run test:distribution`.
- [x] 1.7 Run the real pairs of `api-db` with the built `tinfra` before and after the fix of the counter. Before: `counter-source-vs-id` fails with 500 in 50 of 100 attempts, and `alias-approve-vs-rewrite` still fails with `neither_order`. After: all pass. The rest pass in both.
