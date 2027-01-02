# Proposed 1.0 delta: concurrent operations ([D07–D08, P08–P09](../../plan.md), ADR 0029)

## MODIFIED Requirements

### Requirement: Describe two operations and what can be seen afterwards

`check.concurrency` SHALL take exactly two named operations in `run`, optional `given`, and a `read` projection. A fresh ID and preparation result SHALL be shared by both operations for that case. `read` SHALL receive both named, independently inferred outcomes as `results` in addition to the scenario context. This SHALL work without a project, runner or network.

#### Scenario: Two people leave a team

- **WHEN** `given` creates a two-person team and `run` names a departure for each member
- **THEN** each pair affects only that case's team and `read` can return its sorted remaining members

#### Scenario: Nothing to compare

- **WHEN** fewer or more than two operations are supplied, or `attempts` is not a positive integer
- **THEN** the scenario is rejected with `scenario_failed` before either operation runs

#### Scenario: Observe heterogeneous replies

- **WHEN** `run.small` returns a typed order result and `run.large` returns another type
- **THEN** `results.small` and `results.large` retain their respective types and an unknown name cannot be read in TypeScript

### Requirement: Check an invariant beside the comparison

`check.concurrency` SHALL accept an optional `verify({ results, state })`, where `state` is what `read` returned, under the rules of `Await the verdict of an assertion`. It SHALL run after each sequential reference and each pair. A failure in a reference SHALL end the check as `failed`, say that the invariant fails without concurrency, and start no pair. Violations SHALL tell `stage: 'verify'` from `stage: 'compare'` and keep both when a pair fails both.

#### Scenario: Both orders are already broken

- **WHEN** two people ask for a turn and the application always answers turn 2, in both orders and at once
- **THEN** the comparison alone finds no difference, and a `verify` that requires distinct turns fails the first order, without trying a pair

#### Scenario: Only the pair breaks the invariant

- **WHEN** both orders give distinct turns, a pair gives the same turn twice and `read` returns only the counter
- **THEN** the check fails in `verify`, although the counter matches both orders

#### Scenario: A pair fails both

- **WHEN** a pair leaves a state that neither order leaves and that `verify` also rejects
- **THEN** the report keeps one violation of `verify` and one of `compare`

#### Scenario: The invariant holds and the comparison does not

- **WHEN** `verify` passes for a pair whose projection differs from both orders
- **THEN** the check fails in `compare`, and without `verify` it compares in the same way

### Requirement: Learn both orders before trying them at once

The check SHALL sample A then B and B then A twice each on fresh data before concurrent trials. Repetitions of an order SHALL start at least one second apart. Each run SHALL have the same requested fault conditions as the pairs, freshly armed, and record actual exposure, acceptance and `read`. All references count toward the budget; a separate healthy smoke test cannot replace an adverse reference.

#### Scenario: Compare a pair under sustained latency

- **WHEN** a concrete 100 ms delay is selected for Billing and twenty concurrent pairs are requested
- **THEN** all four sequential controls and twenty pairs run under that delay, with setup and observation excluded from the injection, consuming twenty-four scenarios
- **AND** a timeout already seen in the controls cannot be diagnosed as caused by overlap

#### Scenario: The second operation is refused

- **WHEN** the first of two incompatible writes is accepted and the second conflicts in either sequential order
- **THEN** both observed alternatives are retained, including the identity of the accepted operation and the corresponding projected state

### Requirement: Compare outcomes

The check SHALL compare accepted operation names and `read` projections, ignoring the embedded case ID. It SHALL recognize unsuccessful Fetch and typed protocol results. The author MAY project statuses, response fields and persistent state together. Tinfra SHALL NOT compare entire responses, claim equality of unobserved fields or treat arbitrary exceptions as business refusals.

#### Scenario: The identifier of the attempt

- **WHEN** two projections differ only by their own case ID in otherwise identical values
- **THEN** the run-local ID does not make the references unstable

#### Scenario: A typed client that does not throw

- **WHEN** `result` returns a declared 409 rather than throwing
- **THEN** it is a refusal, its status remains available to `read`, and the accepted operation set reflects that refusal

#### Scenario: The database alone would miss a wrong answer

- **WHEN** a concurrent execution leaves the expected rows but a projected response field differs from both sequential alternatives
- **THEN** the projection difference is reported and the check does not pass on row counts alone

### Requirement: Reject a scenario that cannot be judged

The check SHALL reject with a `TinfraError` coded `scenario_failed`, before trying the pair concurrently, when an order is unstable, an operation is refused in both, setup or observation throws while learning, or `read` returns a Fetch `Response`. It SHALL name the order when its runs differ or `read` throws in it and, when `read` differs, up to ten differing paths with both values, bounded, redacted and without ids. This is not evidence of a race.

#### Scenario: A value that is always different

- **WHEN** only `updatedAt` and `updatedBy` change between samples of an order
- **THEN** the diagnostic names both paths with both of their values, explains how to leave out of `read` what is new each time and says to check what `given` creates if a value should be the same

#### Scenario: An operation that never works

- **WHEN** one named action returns 401 in both orders
- **THEN** it reports the operation and status rather than claiming success or a concurrency anomaly

### Requirement: Try both operations at once

After stable references, the check SHALL run up to `attempts` pairs, one fresh case per trial, with independently varied short start delays bounded by observed durations. The default exploration target remains 100 pairs, subject to the budget. A valid comparable trial SHALL match either observed order. A passing run SHALL NOT assert that the operations overlapped inside the server or that all interleavings were checked.

#### Scenario: The last two members leave

- **WHEN** each reference refuses the last departure but both concurrent departures succeed and no member remains
- **THEN** the check fails on an outcome that neither reference explains

#### Scenario: The application protects the rule

- **WHEN** all requested cases complete and every pair leaves one member with the corresponding refusal
- **THEN** the check returns a passing report limited to those trials

### Requirement: Judge what `read` returns

`read` SHALL run after both operations settle. Waiting for delayed work SHALL be explicit in the user's observation; the checker SHALL NOT repeat a mutation or a read until an initially inconsistent outcome disappears.

#### Scenario: Work that ends after the answer

- **WHEN** the application enqueues work before replying
- **THEN** a caller can wait for the queue's completion condition before returning its projection, and a caller that does not wait observes only what is visible at that time

### Requirement: Fail the test with the difference

The check SHALL stop at the first established mismatch, reject with `CheckError` carrying a structured report and retain `neither_order`: name both operations, their outcomes, the trial and the difference from the closest comparable order, or what `read` returned when only acceptance differs. The trace of any `TinfraError` it rejects with, except `signal.reason`, SHALL start where the check was called. A passing plan SHALL resolve to a report, not `void`.

#### Scenario: Any test runner

- **WHEN** the comparison fails in Vitest, `node:test` or `bun:test`
- **THEN** the test fails and its output contains the message and the line of the test, with the nearest reference and the differing paths or acceptance decisions, not merely an internal stack trace

#### Scenario: Only what was accepted differs

- **WHEN** both members are in the team as after either order, but the application refused one of them
- **THEN** the message says which one was refused and shows what `read` returned

### Requirement: Cancel

`check.concurrency` SHALL accept `signal`. Abortion SHALL halt scheduling, preserve the reason, stop cancellable work and restore any applied conditions, without counting cancelled calls as rejected business operations.

#### Scenario: The runner cancels the test

- **WHEN** the signal aborts while a pair is running
- **THEN** no further attempt starts and the caller receives the cancellation reason

### Requirement: Fail when an operation crashes

A crash that leaves what one of the orders leaves SHALL NOT stop the attempts. When all attempts end and at least one had a crash, `check.concurrency` SHALL reject with `CheckError` carrying `operation_crashed` evidence, naming each operation that crashed, what it got and in how many attempts. A result that neither order leaves SHALL still reject with `neither_order` at the first broken attempt, keeping the crash evidence.

#### Scenario: A crash beside a worse defect

- **WHEN** the application answers 500 in the first attempt and leaves a result that neither order leaves in the third
- **THEN** `check.concurrency` rejects with `neither_order` in the third attempt
- **AND** the report keeps the crash of the first attempt

### Requirement: Fail when an operation crashes without concurrency

When an operation crashes in either order, `check.concurrency` SHALL stop learning and reject with `CheckError` carrying `operation_crashed` evidence before trying both at once. The message SHALL name that order and operation. A crash in both orders is still a crash, not a scenario that cannot be judged.

#### Scenario: A crash without concurrency

- **WHEN** an operation answers 500 when it goes second, and 200 when it goes first
- **THEN** `check.concurrency` rejects with `operation_crashed` and names that order, without trying both at once
- **AND** it does so even if the remaining state matches an ordinary refusal, and no race is inferred

### Requirement: Tell a crash from a refusal

An outcome SHALL be classified as `Classify the outcome of an operation` in behavior-checks says. A crash follows `Fail when an operation crashes` and `Fail when an operation crashes without concurrency`. A transport error, a gRPC status that is neither and a thrown value without protocol evidence are neither crashes nor refusals: the check SHALL reject, naming the operation and the transport code or the error itself.

#### Scenario: The connection closes

- **WHEN** the application closes the connection of one operation and the adapter reports `connection_lost`
- **THEN** the check rejects with `CheckError` naming the operation and `connection_lost`, not a crash

#### Scenario: A gRPC connection drops

- **WHEN** the connection of a gRPC operation drops
- **THEN** the check rejects with `operation_crashed`, naming the operation and its gRPC status

#### Scenario: A gRPC reply over the limit

- **WHEN** an operation writes and its reply exceeds the client's limit
- **THEN** the check rejects naming the operation and `RESOURCE_EXHAUSTED`, and does not compare it as refused

#### Scenario: A client that throws its own error

- **WHEN** an operation throws an error of its own that carries no protocol evidence
- **THEN** it is not a refusal: the check rejects with `CheckError`, naming the operation and that error

#### Scenario: An application that answers 500 by design

- **WHEN** the `run` of an operation turns the 500 that its author expects into `new Response(null, { status: 409 })`
- **THEN** it counts as a refusal, and no option of the check does this for the author

## REMOVED Requirements

### Requirement: Accept crashes that the user expects

**Reason:** `allowCrashes` hid every crash of the scenario, also the ones nobody expected.

**Migration:** Delete `allowCrashes`. If an operation answers 500 by design, turn that answer into a refusal inside its `run`: return `new Response(null, { status: 409 })`.

### Requirement: Allow a refusal that a retry solves

**Reason:** A third write can change the very outcome being compared and can hide a defect. The new check SHALL NOT automatically replay a refused operation to make the observed state fit an order.

**Migration:** Write the retry inside the operation in `run` when that is the policy under test. Preserve evidence of unexpected 5xx and transport failures.

#### Scenario: The loser would succeed on retry

- **WHEN** a pair produces an unexplained 409 and a different state that another write could repair
- **THEN** the first observation is not erased by an automatic resend

## ADDED Requirements

### Requirement: Keep an unexpected server crash independent of the comparison

A crash, an HTTP 5xx or a gRPC status that is one, SHALL fail the check independently of acceptance and `read`, even when the status is declared in the contract. Preserve its evidence from Fetch, a typed result or an error that carries it, even if body capture fails. A legitimate refusal is not a crash. A fault SHALL NOT excuse a crash here, not even a 502, 503 or 504 that the application answers because of it.

#### Scenario: The losing write crashes instead of conflicting

- **WHEN** A then B yields 201 and 409, only A is accepted and `read` returns one row, but a concurrent pair yields 201 and an unexpected 500 with the same accepted operation and the identical row
- **THEN** the verdict is `failed` with `operation_crashed` evidence naming B, status 500 and the affected trial, even if `read` projects no statuses
- **AND** an otherwise identical trial with the legitimate 409 matches the reference without a retry

#### Scenario: A lost reply makes an operation answer 502

- **WHEN** a reply is lost and one operation answers 502 while the final state matches an order
- **THEN** the verdict is `failed` with `operation_crashed` evidence naming the operation, the 502 and the fault

#### Scenario: A later success or missing body cannot hide a crash

- **WHEN** one comparable pair produces an unexpected 500 through a typed result, a thrown HTTP status error or a Fetch response whose body is cut short
- **THEN** the observed 500 remains a failure even if later pairs match or a budget expires, and an independent `neither_order` violation is not lost

### Requirement: Explain adverse conditions without inventing causality

The comparison SHALL use only stable references with comparable observed fault conditions, including the affected operation for a one-shot fault. Identical selectors alone do not prove comparable exposure. Absent sufficient evidence, the check SHALL report `incomplete` with a reason, not a refusal, pass or race. An independently established failure takes precedence.

#### Scenario: One response is lost in different operations

- **WHEN** the same one-shot selector affects A in one order and B in another, and neither operation crashes
- **THEN** a pair where A was affected is not compared as if B had been affected; if comparable alternatives cannot be established the result is incomplete, not `neither_order`

#### Scenario: A write might have committed

- **WHEN** a connection closes after submission and available evidence cannot establish the operation's effect
- **THEN** the check rejects naming `connection_lost`, or the status of a gRPC operation, and records the ambiguity, rather than assuming a refused write or resending it to repair the comparison

#### Scenario: An unidentifiable disrupted operation

- **WHEN** two callers traverse the same path and an injected cut cannot be attributed sufficiently to compare their outcomes
- **THEN** the report explains the missing evidence and marks the comparison incomplete rather than declaring a race or a pass

#### Scenario: A business invariant fails independently

- **WHEN** the test observes a forbidden duplicate write even though the timing of the cut is ambiguous
- **THEN** the invariant failure is retained, independently of whether a concurrency cause can be established
