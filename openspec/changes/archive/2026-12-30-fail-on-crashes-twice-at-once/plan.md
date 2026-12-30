# Fail when the application crashes twice at once

Status: approved on 2026-12-29, as decision 5 of `fail-on-crashes-at-once`.

## Scope and decisions

`survives` fails when a small change makes the application answer 500, but `twice at once` breaks no call and lets the same answer pass when `check` holds. The two halves of one function disagree.

- An attempt of `twice at once` in which a client crashed is broken. A crash is a status of 500 or more, a thrown error whose `response` has such a status, or a `TypeError`. When `check` also fails, its words are reported.
- `allowCrashes: true` gives back the old behavior of `twice at once`. Small changes still fail for a crash.
- Attempts with a broken call do not change: an application may answer 503 when a service is down.
- A thrown error with a `response` now counts by its status, also in small changes. Before, only a `TypeError` was a crash.

**Public API:** the optional field `allowCrashes` of `SurvivalScenario`, `false` by default.

**Risk:** tests that pass today can fail. Nobody has measured how many. The preview policy allows it, and the changeset says it first.

**Not in this change:** `atOnce`.

## Phase 1

- [x] Apply the rule in `protocols/network` and test each defect beside its corrected version.
- [x] Update the README, the guide, the API report, the spec and the changeset.
- [x] Run `bun run verify:fast`.
