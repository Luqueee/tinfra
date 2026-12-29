# Proposed 1.0 delta: concurrent operations ([D07–D08, pending P09](../../plan.md), ADR 0029)

## MODIFIED Requirements

### Requirement: Describe two operations and what can be seen afterwards

`check.concurrency` in `tinfra/checks` SHALL take exactly two named operations in `run`, optional `given`, and a `read` projection. A fresh ID and preparation result SHALL be shared by both operations for that case. `read` SHALL receive both named, independently inferred outcomes as `results` in addition to the scenario context. This SHALL work without a project, runner or network.

#### Scenario: Two people leave a team

- **WHEN** `given` creates a two-person team and `run` names a departure for each member
- **THEN** each pair affects only that case's team and `read` can return its sorted remaining members

#### Scenario: Nothing to compare

- **WHEN** fewer or more than two operations are supplied, or `attempts` is not a positive integer
- **THEN** the scenario is rejected before either operation runs

#### Scenario: Observe heterogeneous replies

- **WHEN** `run.small` returns a typed order result and `run.large` returns another type
- **THEN** `results.small` and `results.large` retain their respective types and an unknown name cannot be read in TypeScript

### Requirement: Learn both orders before trying them at once

The proposed check SHALL sample A then B and B then A twice each on independent fresh data before comparing concurrent trials. Repetitions of an order SHALL start at least one second apart to expose second-resolution timestamps. The reference outcome includes which operations were accepted and what `read` returned. Reference runs count toward the budget.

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

The check SHALL reject before trying the pair concurrently when an order is unstable, an operation is refused in both orders, setup or observation throws during learning, or `read` returns an opaque Fetch `Response` rather than comparable data. It SHALL identify the order and up to ten differing paths with bounded, redacted values. A scenario failure is not evidence of a race.

#### Scenario: A value that is always different

- **WHEN** only `updatedAt` and `updatedBy` change between samples of an order
- **THEN** the diagnostic names both paths and their values, explains how to exclude unstable fields and points to preparation if they should have been stable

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

The check SHALL stop at the first established mismatch, reject with a structured report and retain `neither_order` semantics: name both operations, their actual outcomes, the trial number and the difference from the closest comparable order. A completed successful plan SHALL resolve to a report rather than `void`.

#### Scenario: Any test runner

- **WHEN** the comparison fails in Vitest, `node:test` or `bun:test`
- **THEN** the test fails at the user's call site with the nearest reference and the differing paths or acceptance decisions, not merely an internal stack trace

### Requirement: Cancel

`check.concurrency` SHALL accept `signal`. Abortion SHALL halt scheduling, preserve the reason, stop cancellable work and restore any applied conditions, without counting cancelled calls as rejected business operations.

#### Scenario: The runner cancels the test

- **WHEN** the signal aborts while a pair is running
- **THEN** no further attempt starts and the caller receives the cancellation reason

## REMOVED Requirements

### Requirement: Allow a refusal that a retry solves

**Reason:** A third write can change the very outcome being compared and can hide a defect. The new check SHALL NOT automatically replay a refused operation to make the observed state fit an order.

**Migration:** Make an application-level retry part of the defined operation only when that is the policy under test, or use `check.resilience` with an explicit retry and inspect the first observation. Preserve evidence of unexpected 5xx and transport failures.

#### Scenario: The loser would succeed on retry

- **WHEN** a pair produces an unexplained 409 and a different state that another write could repair
- **THEN** the first observation is not erased by an automatic resend

## ADDED Requirements

### Requirement: Explain adverse conditions without inventing causality

The proposed comparison SHALL allow a concrete supported fault as an input and record the conditions actually observed. It SHALL distinguish failure of an explicit property from a comparison with missing evidence. If actual conditions do not establish comparable references, the checker SHALL NOT claim a race from the network difference alone. P09 in the plan gates the exact reference selection rule.

#### Scenario: An unidentifiable disrupted operation

- **WHEN** two callers traverse the same path and an injected cut cannot be attributed sufficiently to compare their outcomes
- **THEN** the report explains the missing evidence and marks the comparison incomplete rather than declaring a race or a pass

#### Scenario: A business invariant fails independently

- **WHEN** the test observes a forbidden duplicate write even though the timing of the cut is ambiguous
- **THEN** the invariant failure is retained, independently of whether a concurrency cause can be established
