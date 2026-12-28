# Plan

## Scope and decisions

**Approved, in progress.** Add an internal kernel that runs concurrent actors one declared operation at a time, and explores their orders until a check fails. The behavior is in `specs/deterministic-scheduling`; the design and its alternatives are in ADR 0029. Specification §§1.3, 4.6, 8.1 and 8.3 apply.

The maintainer approved four directions on 2026-12-28: a small kernel whose value will come from Tinfra's own resources; the location `runtime/simulation`, making room first; a minimal bounded exploration in this change with everything internal; and one ADR, one spec and this plan as its only documents.

The same day the maintainer also approved ADR 0029, moving `runtime/containers` to `runtime/resources/containers`, and registering `tinfra/runtime/simulation` with `allowedModules: []` and `effectExecution: true`.

**Not in this change:** public API, runner integration, CLI, saved traces, random or priority strategies, preemption bounds, partial-order reduction, resources, teardown, virtual time, faults, external participants, WebAssembly and Nestlet. No dependency is added. `network-survival`, `environment-lifecycle` and the component work stay as they are.

### Evidence

A throwaway prototype outside the repository ran the scenarios of the spec on Node 26.15 and Bun 1.5 with identical output. It used plain promises, not Effect, so it proves the rules and not the implementation. It changed the design in these points:

| Finding                                                                                             | Rule it led to                                                  |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| An actor that catches cancellation and retries stopped every timer of the process, on both runtimes | Later requests never settle                                     |
| A second or late step went unnoticed, depending on microtasks                                       | One event-loop turn before each decision                        |
| Actors started together ran their first lines in either order                                       | Actors start one by one                                         |
| The corrected subscription still failed when the read returned the live object                      | Reads return a copy; the kernel does not clone                  |
| A lock held between operations stalled the run                                                      | Reported as `stalled`; a later contract splits start and finish |
| Rejecting a step of a finished actor caused an unhandled rejection                                  | It never settles; the run reports it                            |

The prototype took about 2 µs per decision with 10 actors, which is a reference and not a target.

The move was tried on a copy: 19 source files, 14 test files and the registry change. The architecture checks, the type check of `packages/tinfra` and the 351 runtime tests passed. `packages/tinfra/etc/index.api.md` keeps the same lines in another order, so it has to be regenerated and reviewed.

### Internal contract

```ts
interface OperationId {
  readonly actor: string;
  readonly operation: string;
  readonly occurrence: number;
}

interface ActorContext {
  readonly signal: AbortSignal;
  step<T>(operation: string, execute: (signal: AbortSignal) => T | PromiseLike<T>): Promise<T>;
  checkpoint(name: string): Promise<void>;
}
type Actor = (context: ActorContext) => unknown;

interface Scenario<State> {
  setup(): State | PromiseLike<State>;
  actors(state: State): Readonly<Record<string, Actor>>;
  check(state: State): unknown;
}

interface Decision {
  readonly enabled: readonly OperationId[];
  readonly selected: OperationId;
  readonly outcome: 'completed' | 'failed' | 'pending';
}
interface Expected {
  readonly selected: OperationId;
  readonly enabled?: readonly OperationId[];
}
interface RunLimits {
  readonly maxSteps: number;
  readonly stallTimeoutMs: number;
  readonly signal?: AbortSignal;
}

type Ending =
  | { readonly status: 'completed' | 'step_limit' | 'cancelled' }
  | { readonly status: 'setup_failed' | 'check_failed'; readonly error: unknown }
  | { readonly status: 'actor_failed'; readonly actor: string; readonly error: unknown }
  | { readonly status: 'invalid_step'; readonly actor: string; readonly operation: string }
  | {
      readonly status: 'diverged';
      readonly expected: Expected;
      readonly enabled: readonly OperationId[];
    }
  | {
      readonly status: 'stalled';
      readonly phase: 'setup' | 'actor' | 'operation' | 'check';
      readonly actor?: string;
    };
type RunResult = Ending & {
  readonly journal: readonly Decision[];
  readonly unfinished: readonly string[];
};

type Exploration =
  | { readonly status: 'exhausted' | 'run_limit' | 'cancelled'; readonly runs: number }
  | { readonly status: 'failed'; readonly runs: number; readonly failure: RunResult };

declare function run<S>(
  scenario: Scenario<S>,
  expected: readonly Expected[],
  limits: RunLimits,
): Promise<RunResult>;
declare function explore<S>(
  scenario: Scenario<S>,
  limits: RunLimits & { readonly maxRuns: number },
): Promise<Exploration>;
```

A list of expected decisions is the only strategy input. Explicit orders, exploration prefixes and repeating a failure all use it. A strategy interface waits for the second strategy that needs one.

### Actor states

```mermaid
stateDiagram-v2
  [*] --> created
  created --> running: started, in name order
  running --> waiting: requests a step
  waiting --> executing: selected
  executing --> running: result delivered
  running --> completed: returns
  running --> failed: throws
  waiting --> cancelled: run ended
  executing --> cancelled: run ended
  running --> cancelled: run ended
```

There is no `blocked` state: the kernel cannot tell an actor that waits for another from one that is slow.

### Implementation notes

- Files under `runtime/simulation`: `index.ts`, `model.ts`, `errors.ts`, `state.ts` (transitions), `decide.ts` (selection and next prefix), `step.ts` (actor context), `run.ts` and `explore.ts`. `state.ts` and `decide.ts` are pure functions without Effect.
- `run.ts` owns deadlines, cancellation and cleanup with Effect and `Scope`, and executes at a Promise boundary.
- Effect 4.2.0 reads the global `setTimeout` and `setImmediate` when it uses them, so faked timers would freeze it. The module captures both when it loads and waits through them with `Effect.callback`. Effect only needs its own `setImmediate` when a fiber runs 2048 operations without suspending; every decision suspends, and a test with 3000 decisions checks it.
- The module may not import `tinfra/runtime/resources`, so no `TinfraError` code is reserved yet.

## Phase 1: Room in the runtime

**Contracts:** no public change; the API report is only reordered.

**Tests:** the existing ones, moved with their module.

- [x] 1.1 Move `src/runtime/containers` and `test/runtime/containers` to `runtime/resources/containers`, with their imports and registry entries. No alias stays behind.
- [x] 1.2 Regenerate the `tinfra` API report and confirm that sorting its lines gives the previous report.
- [x] 1.3 Run `bun run verify:fast`.

## Phase 2: One run

**Contracts:** internal `run`, `step` and `checkpoint`; every requirement except exploration.

**Tests:** each scenario of the spec, plus the transition table and `decide.ts` as pure functions.

- [x] 2.1 Register the module and write the model, the transitions and the selection.
- [x] 2.2 Write the actor context and the run, with deadlines, cancellation and cleanup.
- [x] 2.3 Test faked timers, listeners, unhandled rejections and simultaneous runs explicitly.
- [x] 2.4 Run the same scenarios on Node and Bun and compare their JSON. The module is not exported, so bundle a test entry for Node.
- [x] 2.5 Run `bun run verify:fast`.

## Phase 3: Bounded exploration

**Contracts:** internal `explore`.

**Tests:** the run counts of the spec, the subscription and withdrawal scenarios in both versions, 1000 repetitions with random arrival, and a property test that compares the visited orders with a direct enumeration for small numbers of actors and operations.

- [x] 3.1 Write the depth-first exploration, retaining only the last journal.
- [x] 3.2 Add the acceptance scenarios and run them on Node and Bun.
- [x] 3.3 Measure the time per decision and the retained memory, separately for the pure functions and for whole runs, with 2, 10 and 50 actors on both runtimes. Record the results here; set no budget in CI yet.
- [x] 3.4 Confirm that the published `tinfra` package contains no new entry point and that its import cost did not change.
- [x] 3.5 Run `bun run verify:fast`.

### Measurements

One Linux x64 machine, on 2026-12-28, with operations that do no work. Each actor requests 10 operations. Times are medians, in microseconds, on Node 26.15 / Bun 1.5:

| Actors | Choose an operation | Find the next prefix | Whole run, per decision |
| ------ | ------------------- | -------------------- | ----------------------- |
| 2      | 0.01 / 0.02         | 0.4 / 0.3            | 7.6 / 4.5               |
| 10     | 0.04 / 0.05         | 0.7 / 0.8            | 8.1 / 5.0               |
| 50     | 0.22 / 0.22         | 2.9 / 2.4            | 7.8 / 5.6               |

- Exploring 3432 orders of 14 decisions took 0.48 s on Node and 0.26 s on Bun, and retained no measurable memory.
- The prototype took about 2 µs per decision without Effect. The difference is the cost of the deadlines and scopes of each decision, and real operations will hide it.
- The packed `tinfra` gains only type declarations for this module (5.6 KB before `explore`). It has no JavaScript for it and no new entry point, so importing the package costs the same.

## Risks still to be proven

- **Older runtimes.** The kernel gives the same results on Node 24.24, Node 26.15 and Bun 1.5. Older versions were not tried.
- **Instrumentation effort.** Nobody has yet tested real application code this way. If declaring each operation is too much work, the later phases lose their purpose. Try it on one real case before proposing a public API. ADR 0029 records the first trial, on a Go service, which did not answer this.

## Later changes

On hold: ADR 0029 says what would justify them. Each one needs its own proposal and approval, in this order unless evidence changes it:

1. **Saved traces:** a versioned format, strict replay and checking a fix. An old trace can only fail again, pass in that order or no longer apply; proving a fix takes a new exploration.
2. **Public API and runners:** names, defaults, reports and the command. `tinfra replay` is already reserved for another purpose.
3. **Tinfra resources:** a clean state for each run and separate decisions for start and finish. A test scope cannot contain another and a test callback receives no scope, so this needs its own design.
4. **Virtual time and faults,** then **external participants** and **machine snapshots**. In Nestlet a fork copies only the disk; memory needs a snapshot and restore.
