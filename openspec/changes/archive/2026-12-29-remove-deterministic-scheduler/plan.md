# Remove the deterministic scheduler

## Scope and decisions

The maintainer decided on 2026-12-29 to remove the internal kernel of ADR 0029, after a trial in which it rejected no wrong fix that `atOnce` let through. The ADR records the trial and what would reopen the decision.

- It was never exported or used by another module, so no observable behavior changes and there is no delta. Its specification only described the kernel and is deleted with it.
- `runtime/containers` does not move back: nothing needs it, and it would touch 33 files.

## Phase 1

- [x] Delete the module, its tests, its registry entries and its specification.
- [x] Record the outcome in ADR 0029.
- [x] Run `bun run verify:fast`.
