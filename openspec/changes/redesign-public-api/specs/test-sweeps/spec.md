# Proposed 1.0 delta: sweeps move to `check.sweep` ([plan](../../plan.md), phase 6)

## REMOVED Requirements

### Requirement: Run independent checks to the end over one scenario

**Reason:** `check.sweep` from `tinfra/checks` replaces `sweep()` from `tinfra/vitest`. It works with any runner and needs no final call.

**Migration:** Use `await check.sweep(async (step) => { ... })` and call `step(name, run)` for each check. See "Run every step of a sweep" in behavior-checks. The API report of phase 6 settles the printed step lines and the summary.

#### Scenario: A sweep in another runner

- **WHEN** a `node:test` or `bun:test` test runs a sweep
- **THEN** it uses `check.sweep`, with no import from `tinfra/vitest`

### Requirement: Fail once, at the end, with every cause

**Reason:** There is no `finish()` to call. The sweep rejects by itself when its body ends.

**Migration:** Delete the call to `finish()` and await the sweep. "Run every step of a sweep" in behavior-checks names each failed step and keeps its cause. A sweep that runs no step used to pass; it now ends `incomplete`. The API report of phase 6 settles the printed step lines and the summary.

#### Scenario: A failed step without a final call

- **WHEN** a step fails and the caller only awaits the sweep
- **THEN** the test fails
