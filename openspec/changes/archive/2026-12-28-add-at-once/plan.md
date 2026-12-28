# Check two different operations at once with `atOnce()`

Status: approved on 2026-12-28. Both phases are done.

## Scope and decisions

`net.survives()` sends the same operation twice at once. It cannot see what happens when one person deletes a project while another adds to it, or when the last two members of a team leave together. The user writes both operations and how to read the result. Tinfra learns what each order leaves, sends both at once and compares:

```ts
import { atOnce } from 'tinfra';

test('a team keeps one member', async ({ signal }) => {
  await atOnce({
    given: (id) => createTeam(id, ['ana', 'leo']),
    run: {
      'ana leaves': (id, team) => leave(team, 'ana'),
      'leo leaves': (id, team) => leave(team, 'leo'),
    },
    read: async (id, team) => (await membersOf(team)).map(({ name }) => name),
    signal,
  });
});
```

There is no rule to write: "one after the other" is the rule. It adds one capability, `concurrent-operations`, and does not change `network-survival`. [ADR 0029](../../../../docs/decisions/0029-deterministic-scheduling.md) keeps the deterministic scheduler out of this: random delays found the same bugs without instrumenting anything.

### Decisions

The maintainer approved the four recommendations on 2026-12-28.

1. **A separate function, not an option of `survives`.** `survives` needs a `check` and is about the calls an application makes to other services. This needs neither: it compares two orders and never touches the network. Joined, half of the fields of each would not apply to the other.
2. **Public API, from the root `tinfra` entry, as a preview.** One value, `atOnce`; one type, `AtOnceScenario`, with `given`, `run`, `read`, `tries` and `signal`; and one error code, `neither_order`. A scenario that cannot be judged uses the existing `scenario_failed`. It resolves to nothing: there is no report type and no error class until someone needs to read one from code.
3. **One new module,** `tinfra/protocols/at-once`, with `effectExecution` and `tinfra/runtime/resources` (for `TinfraError`) as its only allowed module. `protocols/network` already has the 8 files that the policy allows, and `runtime` its 6 directories.
4. **A 500 that leaves no damage passes,** as it does in `twice at once` of `survives`. Failing would report a real but minor defect, such as the 500 instead of 412 below, and also applications that crash on a conflict and work when asked again. The cost: the user does not see it.

### Design

- **What fails is the result, not the timing.** An outcome is which operations were accepted and what `read` returned. It must equal that of one of the two orders.
- **The loser may try again.** An application that answers 409 to the slower edit is correct, although nothing it leaves matches an order that applied both. Without a retry, a correct application of this kind failed in every attempt.
- **Unstable values are an error, not something to hide.** Dates and new identifiers would differ always. Hiding them silently could hide a bug, so `atOnce` names them and asks to leave them out. The `id` of the attempt is the exception: Tinfra made it, so it is compared as the same text.
- **It stops at the first broken attempt** and tries 100 by default.
- **No seed.** The delays are random and the network and the application decide the rest, so a seed would promise a repetition that it cannot give.
- **Lifecycle in Effect, a promise outside,** as in `network`. Comparing and writing the message are pure functions.
- **No port.** No technology appears: an operation is any function, so HTTP, RPC and a queue look the same.

### Evidence

From a prototype of 119 lines outside this repository. Two agents chose 12 pairs per project from the documentation alone, before starting the service and without reading its code.

| Project       | Pairs run | Real bugs                     | False alarms |
| ------------- | --------- | ----------------------------- | ------------ |
| Vikunja 2.9.1 | 12        | 4, not known to us            | 0            |
| `api-db`      | 11        | 1, with a cause already known | 0            |

- The five bugs were found in 60 of 60 runs, by attempt 8 at the latest, only by comparing.
- A pair that passes took 1.6 to 6.7 seconds for 100 attempts.
- The prototype also repeated `read` for up to 5 seconds before failing. That changed the result of no attempt and made each failure 5 seconds slower, so it is not proposed.
- The four of Vikunja were reproduced again from an empty database: a deleted project keeps a live sub-project, a team is left with nobody, a card disappears from its board, and two projects get the same unique identifier.
- Sending one request twice does not show them. This was measured for `api-db`; for Vikunja it follows from the operations.
- One pair could not be judged until its `read` leaves out an identifier, and the message named it.
- One pair answered 500 instead of 412 in about 90 of 100 attempts without damage, and passes. See decision 4.

### Risks and limits

- **Passing proves little.** It says that 100 attempts on one machine matched. The older bugs of `api-db` need values or pairs that these tests did not choose.
- **`read` decides.** One that looks at too little passes. One that returns a list in no fixed order fails without a bug.
- **Late work is invisible.** An application that loses an update 200 ms after answering passed in the prototype, because `read` was too early in every order. `read` has to wait for it.
- **Some applications are not meant to behave like one after the other,** for example a counter that is approximate on purpose. For them it is the wrong tool.
- **It costs the user about 30 lines per pair,** almost all to create the data and read it back.
- **Two projects and 24 pairs are not a rate,** and the agents may have known Vikunja from before.
- **Attempts leave data behind,** as in `survives`; `given` creates it for each one.

### Out of scope

- Three or more operations, and choosing the pairs for the user.
- Small changes to the data, and broken calls during a pair.
- Repeating the exact order that failed.

## Phase 1: Compare two operations at once with both orders

**Contracts:** `atOnce`, `AtOnceScenario` and the code `neither_order`, exported from `tinfra`; the module of decision 3.

**Tests:** in `packages/tinfra/test/protocols/at-once/`, against small in-memory applications, each defect beside its corrected version. Type tests: `run` and `read` receive what `given` returns, and `undefined` without it.

- [x] 1.1 Record the maintainer's answers to the four decisions here, then register the module.
- [x] 1.2 Learn both orders and reject what cannot be judged: not two operations, different runs, an operation refused in both, and a `given` or `read` that throws.
- [x] 1.3 Try both at once, retry what was refused, stop at the first broken attempt, and cancel.
- [x] 1.4 The message: both operations, the attempt, the difference and the closest order, with a test that no header, address, query or body of an operation appears.
- [x] 1.5 Export it, update the API report, the README and add a changeset; run the focused tests, `bun run typecheck` and `bun run verify:fast`.

Result: 30 focused tests pass, and `bun run verify:fast` passes with 2032 tests, 1 skipped and 0 failed. The scenario "Any test runner" is covered by the consumer checks of 2.3. The review added two rules that the prototype did not have: a refused operation is sent again also when `read` throws, and a `read` that returns a `Response` is rejected, because any two are equal when compared.

## Phase 2: Explain it and prove the packaged version

**Contracts:** no public changes.

**Tests:** the example of the guide runs as written; the packed `tinfra` finds the five known bugs and passes the other pairs.

- [x] 2.1 A guide next to `network-failures.md` with one runnable example, what to put in `read`, late work and the limits above; mention it in `website/content/llms/tinfra.md`.
- [x] 2.2 Run the 23 pairs of the experiment with the packed `tinfra` instead of the prototype and record the result here.
- [x] 2.3 Add it to the consumer checks of `tests/distribution/protocols` and run `bun run verify:fast` and `bun run verify:docs`.

Result, with the packed `tinfra` instead of the prototype:

- The five known bugs were found in 60 of 60 runs, by attempt 10 at the latest, each in 1.1 to 2.3 seconds.
- The other 18 pairs passed in both rounds, with 100 attempts in 1.6 to 6.6 seconds. One needed three values left out of `read`, and each was named in a separate run, so the error now names them all.
- `node:test`, `bun:test` and Vitest fail and show the message, in the consumer check.
- What a stranger understands of a message depends on the names given to the operations and to the values of `read`.
