# Protect what Tinfra only borrows

Tinfra never stops, resets or isolates a borrowed resource. One hole was left: `introspect` ran the configured migration on a borrowed database, also with `--check`. It needs a hand-made resource (`{ ...external({ url }), schema }`), because a plain `external()` has no schema.

## Decisions

1. **The rule:** Tinfra never changes a borrowed resource on its own. What a test calls is the author's decision.
2. **Refuse, do not skip.** Skipping the migration would read an old schema without saying so.
3. **No permission option for `atOnce` and `survives`.** They receive functions and cannot tell what these reach, so an option would promise a protection that does not exist. The guide warns instead.
4. **Generated cases (Phase 4) will need explicit permission** for a borrowed target. Nothing is added until they exist.

## Phase 1 — Refuse the migration

- [x] Reject `introspect` before anything runs when the resource is borrowed and has a migration.
- [x] Correct the CLI reference, warn in the guide of `atOnce`, and write the rule in the specification.
