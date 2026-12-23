# Check that an application survives a bad network with `net.survives()`

Status: approved on 2026-12-23. The three phases are done and accepted; it is released as a preview.

## Scope and decisions

A test that passes says little about the reply that got lost, the button pressed twice or the total of zero. The user writes what the client does and what must be true in the end; Tinfra finds the calls to break and the data to change:

```ts
import { network } from 'tinfra';

test('charges once', async () => {
  await using net = await network({ services: { bank: 'http://localhost:4001' } });
  await startShop({ BANK_URL: net.url.bank });

  await net.survives({
    example: { total: 4200 },
    run: (id, order) => buy(id, order),
    check: async (id, order) => expect(await chargesOf(id)).toEqual([order.total]),
  });
});
```

It needs no Tinfra project, container, contract or particular runner. The application can be written in any language, as long as it speaks HTTP and its service addresses can be configured. The network can also stand in front of the application under test, between it and its caller.

It delivers part of Phase 4 of the specification (bounded, seeded negative cases) and follows §8.1 (reproducible seeds), §8.2 (explicit deadlines) and §11 (fault injection needs an authorized target and a bounded budget; no payloads in output). `test-sweeps` does not overlap: `sweep()` runs checks the user wrote over one scenario; this change repeats one scenario under conditions the user did not write.

### Decisions

The maintainer approved the five recommendations on 2026-12-23. One was not possible as written: decision 2 placed the module in `src/runtime/network`, but `src/runtime` already has the 6 directories that `STRUCT-002` allows. It is `tinfra/protocols/network` instead, with the same permissions; the public API does not change. The maintainer confirmed that path the same day.

1. **Public API, from the root `tinfra` entry.** Values: `network`, `Fragile`. Types: `Network`, `NetworkOptions`, `NetworkService`, `SurvivalScenario`, `SurvivalReport`, `SurvivalTry`. The names say `Survival` because `Scenario` and `Report` are too generic for a root with hundreds of exports. No subpath and no new package.
2. **One new module**, `tinfra/protocols/network`, with `effectExecution` and `tinfra/runtime/resources` (for `TinfraError`) as its only allowed module.
3. **Error codes:** `invalid_network`, `network_busy`, `scenario_failed`, `fragile`.
4. **Loopback only.** A service address must be `localhost`, `127.0.0.1` or `[::1]`. Anything else needs a function, `(request) => fetch(...)`, so breaking calls to a remote system is always written on purpose. ADR 0016 refuses `localhost` for addresses that a workspace runtime returns; it is accepted here because the user types it. The cost: a test that runs inside a container and reaches services by name has to write that function.
5. **100 small changes by default.** With 20, one seed in five missed a truncated cent in the prototype; with 100, none of 20 seeds did. They run last and cost most of the time in fast applications.

### Design

- **Three faults, not a catalogue.** `unreachable`, `reply lost` and `error 503` separate the cases that matter to the caller: not done, done without knowing it, and refused for now. Slow replies, crashes and repeated messages are left out.
- **Lifecycle in Effect, promises outside.** Listeners, held calls, waits and cancellation live in one `Scope`; `network` and `survives` run it at the module boundary with `signal`. Generating changes and rendering the report are pure functions.
- **No port yet.** There is one transport, and no technology appears in the API. A second one, such as unary gRPC, would be another listener in front of the same rules, with `services`, `run` and `check` unchanged; the port is extracted when it exists.
- **Files:** `index.ts`, `model.ts`, `server.ts` (listeners and forwarding), `wire.ts` (which call to break), `attempt.ts` (one attempt and its waits), `survives.ts` (which attempts), `changes.ts`, `report.ts`. This is exactly the limit of 8 files; a ninth needs a cohesive submodule, which is another registration to approve.

### Differences from the prototype

- An application that never calls the network fails. The prototype passed with a note that nobody sees in a green test.
- `network()` without services does not patch the global `fetch`. The prototype did, which changes the whole process and any test running beside it.
- No `everything` option. A call skipped because another variant tried it can be tried with a separate `survives`.
- Response bodies are not printed. A `run` that throws can put what it needs in its message.
- Cancellation, one scenario at a time and loopback only are new, so the evidence below does not cover them.

### Evidence

From a prototype of about 640 lines outside this repository, on Node only:

| Application                          | Broken                                                  | Seconds    |
| ------------------------------------ | ------------------------------------------------------- | ---------- |
| Hyperswitch                          | 2: a double charge, already known, and a strict `check` | 29         |
| Saleor                               | 0                                                       | 44         |
| Private Go API, 4 operations         | 1: an effect applied twice after a lost reply           | 14–32 each |
| Lab checkout, 10 planted defects     | 5 found                                                 | 16         |
| Lab reservations, 10 planted defects | 5 found                                                 | 44–148     |

- The defect in the Go API happened in 3 of 3 clean rounds and in 4 of 4 runs without the tool. It was suspected from reading the code before running it, so this shows that the tool confirms it, not that it discovers what nobody suspects.
- Chatwoot and Logto, tried only before small changes existed, had 0 broken. Those rounds gave the same result in 40 of 40 repetitions.
- 10 harmless edits to the labs caused no new failure.
- The labs and the four public products were used while designing the tool. How often it finds an unknown defect in a new project has not been measured.

### Risks and limits

- **`check` decides.** One that is too strict reports a failure the product never promised to avoid, as with the 503 of Hyperswitch; one that looks at too little passes.
- **It misses defects.** It found half of those planted. It breaks one call and changes one value at a time. A race that makes no HTTP call may not be caught by `twice at once`.
- **It takes longer than a runner allows by default.** Vitest stops a test at 5 seconds. The documentation must show the timeout in the first example and pass the `signal`.
- **An application that polls is slow to judge**, because it is never quiet: the 148 seconds above. Not solved.
- **Attempts leave data behind** and may use up stock; `given` creates it for each attempt.
- **HTTP/1.1, complete bodies.** No streaming, server-sent events, WebSocket or gRPC, and nothing between the application and its database.
- **`host: '0.0.0.0'` exposes the services on the machine's network** while the test runs. It is never the default.

### Out of scope

- **A network declared in `tinfra.config.ts`.** With `tinfra test`, resources start in the main process and tests run in workers, so breaking a call from a test needs a control channel between them. That is a separate proposal. Until then a bound service works with a literal address and a fixed `ports`, one test file at a time.
- Discovering the calls or the `check` without the user, recorded traffic, and a report file.

## Phase 1: Break calls and repeat clients

**Contracts:** `network`, `Network`, `NetworkOptions`, `NetworkService`, `Fragile`, `SurvivalReport`, `SurvivalTry`, and `SurvivalScenario` with `example`, `variants`, `given`, `run`, `check`, `patience` and `signal`. Without `changes`, the example is only a value.

**Tests:** in `packages/tinfra/test/protocols/network/`, against small HTTP applications started by the test; one correct application and one per defect, so that every fault has a test that passes and another that fails.

- [x] 1.1 Record the maintainer's answers to the five decisions here, then register the module.
- [x] 1.2 `network()`: forwarding, services as functions, `ports`, `host`, validation, and release after success, failure, partial start and `close()` during a scenario.
- [x] 1.3 `survives()`: unbroken attempt, unused network, two clients at once, the three faults, retry with the same `id`, late calls of earlier attempts, waits, `network_busy` and cancellation.
- [x] 1.4 Report and `Fragile`: table, grouped explanations, attempts not tried, and a test that no header, query or body appears.
- [x] 1.5 Type tests: `url` has only the declared names, `ports` accepts only those, and `run` and `check` receive what `given` returns or else the example.
- [x] 1.6 Run one passing and one failing scenario under Vitest, `node:test` and `bun:test`.
- [x] 1.7 Package README section with the timeout and the limits, distribution consumer at type and runtime level, API report and changeset.
- [x] 1.8 Focused tests, `bun run verify:fast`, `bun run check:api`, `bun run check:architecture` and `bun run test:distribution`.

**Results (2026-12-23, Linux x64, Bun 1.5.0 and Node 26.15.0):**

- All the checks of 1.8 pass; `verify:fast` ran 1478 tests. The 31 of this module also pass under Vitest on Node.
- For 1.6, a shop with an idempotency key passed and one without it failed under the three runners, against the built package, and the output of each showed the report. It was a manual run; the distribution consumer keeps the same two shops under Node.
- `patience` also limits how long a silence `survives` waits for, so a fast application can be checked in a few seconds.
- `tests/distribution/rpc` is now `tests/distribution/protocols`: the directories of the distribution consumers were at their limit too.
- Not tested: `https:` services and `host` with an IPv6 address.
- A service played by a function that throws looks like a service that is down; its error is not shown.

## Phase 2: Small changes

**Contracts:** adds `changes` and `seed` to `SurvivalScenario`, and the changes with their seed to `SurvivalReport`. If Phase 1 is released on its own, this makes existing tests with an `example` try 100 changes; release both together or say so in the changeset.

**Tests:** the generator as a pure function; refusal, crash and accepted-but-wrong against the applications of Phase 1.

- [x] 2.1 Seeded generator: one value at a time, same type, fields taking turns, no duplicates, and no change to values that are not plain JSON.
- [x] 2.2 Classification, leaving a field after its first failure, breaking calls first seen in a change, and the warning when the example ends up refused.
- [x] 2.3 Report section, README, distribution consumer and API report.
- [x] 2.4 The checks of 1.8.

**Results (2026-12-23, same machine):**

- All the checks of 1.8 pass; `verify:fast` ran 1493 tests. An earlier run failed once in the Dragonfly driver, whose container was not ready in 30 seconds; this change does not touch it. The 46 tests of this module also pass under Vitest on Node.
- 100 changes to a shop that answers at once took about 15 of the 17 seconds of the scenario.
- `SurvivalTry.fault` is now optional: it is absent when only the data changed.
- When the client of an unbroken attempt fails, `check` no longer runs: its message added nothing and cost up to `patience`.
- `Given` defaults to `never` in the signature of `survives`. Without it, TypeScript rejected a valid scenario with `given` and a `check` declared elsewhere.
- Not tested: whether the edge values raise false alarms in real applications, for example one that trims the spaces of a text. Phase 3 must look at it.

## Phase 3: Proof with real applications

**Contracts:** no public changes.

**Tests:** the prototype's cases against the built package, kept outside this repository.

- [x] 3.1 Repeat the Go API, Hyperswitch and both labs. The results must match the table above, apart from what the differences listed explain; record each result and its time here.
- [x] 3.2 Try at least two projects that were not used to design it, with the `check` written before running, and reproduce every failure without the tool before counting it. Record the results also when nothing is found.
- [x] 3.3 With that evidence, the maintainer decides whether to announce it, keep it as a preview or remove it before a stable release.

**Decision of 3.3 (maintainer, 2026-12-23):** keep it as a preview, said in the README, the API documentation and the changeset. It has been tried on three new projects, it misses half of the planted defects, and only its author has used it. Announce it after someone else has used it in their own project.

**Results of 3.1 (2026-12-23, same machine, built package under Node 26.15.0):** every case broke the same calls as with the prototype.

| Application                            | Broken                                                 | Seconds                                      |
| -------------------------------------- | ------------------------------------------------------ | -------------------------------------------- |
| Hyperswitch, 3 rounds                  | 2 in each: the double charge and the strict `check`    | 29                                           |
| Private Go API, 4 operations, 2 rounds | 1: the effect applied twice, 120 s paid for 60 s       | 14–32 each                                   |
| Lab checkout, 10 planted defects       | 5 found; the correct version and 5 harmless edits pass | 17 when nothing breaks, 8–31 otherwise       |
| Lab reservations, 10 planted defects   | 5 found                                                | 45–142 (9 and 32 for the two that end early) |

- Both real defects were reproduced again without the tool.
- The correct version of the reservations lab and its 5 harmless edits break in one call, as with the prototype: a lost reply leaves a hold without a reservation. One of the 5 planted defects shows only as a different explanation of that same call.
- About 80 of the 100 changes to the reservations lab are refused because its stock runs out, which the report says. The scenario creates none in `given`.
- The labs ran four at a time. Saleor was not repeated; 3.1 does not ask for it.

**Results of 3.2:** three projects, each with its version, documented promises and `check` written before starting it.

| Project                                   | Broken             | Seconds |
| ----------------------------------------- | ------------------ | ------- |
| Svix 1.107.1, webhook delivery            | 0                  | 32      |
| Miniflux 2.3.6, subscribing to a feed     | 0                  | 32      |
| listmonk 6.2.0, message through a gateway | 3 tries, 2 defects | 35      |

- **listmonk loses an accepted message.** With 2 retries configured ("Number of times to retry when a message fails"), a gateway that is down or answers 503 once never gets the message again, and the client saw 200. Without the tool: nothing 30 seconds later. This one was suspected from reading its code before running, so it is a confirmation.
- **listmonk rewrites large numbers.** `2147483648` reaches the recipient as `2.147483648e+09`. Without the tool, every number tried from 1,000,000 on is affected (`12345678` arrives as `1.2345678e+07`) and 999,999 is not. Nobody suspected it: a small change found it.
- Neither defect has been reported to the project.
- Three rounds of each project, with different seeds, gave the same result. The `check` never changed after the first run. One scenario had a mistake: `given` returned the `id` instead of the data, which TypeScript would have rejected.
- No small change raised a false alarm in the seven applications. None of them trims a text that its `check` compares, so that case is still untested.
- **Fixed in Tinfra:** a service played by a function saw `http://service/…` in `request.url`, so links built from it led nowhere, and Miniflux lost 8 seconds per attempt looking for that host. It now sees the address in `url`. The three projects of 3.2 ran again with the fix, and Hyperswitch and the Go API ran only with it; the labs, which ran before, use no such service.
- One person wrote the tool and every `check`. Whether someone else finds it easy to use has not been measured.
