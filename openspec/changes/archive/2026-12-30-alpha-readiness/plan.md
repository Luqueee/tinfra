# Plan

## Scope and decisions

Prepare one first-alpha candidate without committing, pushing, dispatching remote release workflows or publishing. The crash-recovery, local-projects and contract-compilation deltas preserve existing APIs and ownership boundaries. Existing artifact-set updates remain non-transactional. Follow ADR 0011, the package-distribution specification and engineering verification requirements in §21.

## Phase 1: Verify the first-alpha release path

**Contracts:** No new public API or workspace boundary. The release tag remains unpublished.

**Tests:** Reaper lifetime after acknowledgement; Vitest cancellation and cleanup ordering; direct explicit and inferred needs; handwritten and stale generated contracts; isolated first-run demo from exact versioned tarballs.

- [x] 1.1 Fix reaper lifetime and test startup timeout after acknowledgement and real cleanup.
- [x] 1.2 Stop Vitest before host teardown and preserve execution and cleanup failures.
- [x] 1.3 Account for direct test registrations during resource inference.
- [x] 1.4 Protect handwritten contracts and explain recovery from interrupted existing-artifact updates.
- [x] 1.5 Align release notes and validate the versioned candidate, including the clean install command shown in the README. Record platform or access checks that require a separate environment.
- [x] 1.6 Run focused regressions, `bun run verify:fast` and applicable release checks; report observed results and untested paths.
