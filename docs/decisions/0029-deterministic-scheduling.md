# 0029 — Deterministic scheduling

Status: withdrawn. The kernel was removed on 2026-12-29; see [Outcome](#outcome). The rest of this record is kept as it was written.

## Context

Some bugs appear only when concurrent work interleaves in one particular order. Two withdrawals read the same balance; a worker expires a subscription that was renewed after it read it. A test that runs once rarely hits that order and cannot repeat it.

`network().survives()` does not cover this. It breaks HTTP calls and waits on wall-clock quiet periods, and its seed picks data values, not orders. (`check.resilience` has since replaced `survives`.)

Tools exist. [tear](https://github.com/anomalyco/tear) 0.4.0 (MIT) found the subscription bug in our trial, replayed it 20 times out of 20 and passed the corrected code. It also needs explicit instrumentation. The only real resource we found it managing is MySQL. What Tinfra can add is a clean set of its own resources and typed clients for each explored order, and that needs a kernel whose boundaries fit the Tinfra runtime.

## Decision

- **A small cooperative kernel, not a framework.** It orders the operations an actor declares with `step`. It does not control threads, processes, undeclared promises or I/O, and nothing may describe it as full determinism.
- **One operation at a time.** Selecting an operation starts it, waits for it to settle, delivers its result and lets its actor run to its next `step`. No other declared operation starts in between.
- **Stability is a condition, not a delay.** A decision is taken when every unfinished actor is waiting on a `step`. The kernel then lets one event-loop turn pass, only to notice misuse and to keep timers and cancellation alive.
- **Exploration replays prefixes.** Each run starts from a fresh `setup` and repeats earlier decisions, so no JavaScript heap is copied. The first strategy is depth-first and bounded by a number of runs.
- **Effect runs the kernel but does not order it.** Effect owns deadlines, cancellation and cleanup, behind a Promise. Its `Scheduler` is not the ordering mechanism: in 4.2.0 `Effect.promise` resumes a fiber directly, without going through it.
- **One internal module, `tinfra/runtime/simulation`,** with no dependency on other modules. Nothing is exported from the package until a later change proposes a public API.
- **`runtime/containers` moves to `runtime/resources/containers`** to make room, because `src/` and `src/runtime/` already hold the six directories the policy allows. `runtime/resources` already depends on it. No public symbol changes.

## Trial on a real service

On 2026-12-28 the kernel ordered the Postgres statements of two unmodified replicas of a private Go service, through a throwaway proxy that turned each statement into a `step`.

- It found four lost-update and limit bugs within 3 to 6 runs. Each one failed again 20 times out of 20, in the same order.
- It was not needed to find them. Sending both requests at once with a random delay of 0 to 4 ms hit all four within two tries.
- Two of the three correct controls stalled on row locks, so today it cannot confirm that code protected by locks is right.
- The proxy took about 150 lines and covers only Postgres. Declaring `step` inside TypeScript application code remains untested.

The kernel therefore stays internal and unused. Extend it only for a bug that cannot be reproduced otherwise, or to check a fix against every order, and solve locks first. Remove it if neither need appears.

## Alternatives rejected

- **Adopting tear.** It would add a native binary, and its TypeScript command needs Bun. It would still leave the resource work to us. Worth revisiting if the later phases stop adding anything over it.
- **fast-check's scheduler.** `schedule` receives work that has already started, and it decides that things are quiet by counting 50 microtask ticks.
- **Generators instead of `async` functions.** They make the frontier explicit, but application code would have to be rewritten to be tested. Async functions reach the same guarantee once misuse is reported.
- **Patching `Promise`, timers or `fetch`.** It would affect the test runner and other tests, and would still miss native I/O.
- **Moving `containers` to `infrastructure`.** The runtime would then depend on infrastructure.
- **A separate package or a policy exception** for the directory limit.

## Consequences

- An operation that waits for something another actor holds, such as a database lock, stalls the run although the application would not deadlock. Real resources need "started" and "finished" as separate decisions, which is a later change to this contract.
- A circular wait and a slow call look the same from outside. Both are reported as `stalled`, never as a deadlock.
- The number of orders grows very fast: 3 actors with 5 operations each have 756,756. An exploration that stops at its limit proves nothing about the rest.
- Persisted traces, public API, resources, virtual time, faults and external participants each need their own change. The specification defers broad fault injection (§1.3) and reserves `tinfra replay` for recorded inputs (§4.6), so those changes must resolve both first.

## Outcome

`atOnce()`, which `check.concurrency` has since replaced, shipped after this decision. It repeats two operations at the same time and compares what they leave with both orders, without a proxy or `step`. The one need left for the kernel was to check a fix against every order. A second trial, on 2026-12-29, put both tools on five known concurrency bugs of the same Go service. The rule was fixed before running it: keep the kernel only if it accepts every correct fix, locks included, and also rejects a wrong fix that `atOnce` lets through in at least 4 of 5 runs.

| Versions        | Kernel                                 | `atOnce`, 5 runs each |
| --------------- | -------------------------------------- | --------------------- |
| 4 correct fixes | all accepted, with every order visited | all accepted          |
| 8 wrong fixes   | all rejected                           | all rejected, always  |

- **Locks were solved.** With about 150 more lines in the kernel, the controls that used to stall visited every order.
- **It added nothing to the verdicts.** So it is removed, and the later phases (saved traces, public API, resources, virtual time, faults) are dropped.
- **What this does not prove.** The wrong fixes were written by us, for one service and with two requests each. A fix with a much narrower race could still pass `atOnce`. A real one that does is the reason to reopen this decision.

The code is in the history up to `dbc42d92`, under `packages/tinfra/src/runtime/simulation`. `runtime/resources/containers` stays where it is.
