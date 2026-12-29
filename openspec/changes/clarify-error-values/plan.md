# Clarify error values

## Scope and decisions

Two errors did not give the user what is needed to fix the problem:

- When two runs of an order differed, `atOnce` named the places but not the values. It also said to leave them out of `read`, which is wrong when the cause is `given`.
- When an OpenAPI document was over the slice limit, the error did not say how large the document is or which option raises the limit. The `openapi` importer also ignored `limits`.

The `atOnce` message now shows both values of each place, up to ten, and names both `read` and `given`. Each run replaces its own id. The import error gives the counts, the limits and the `limits` value to pass. No new API.

**Not in this change:** how `atOnce` judges a 5xx, `survives`, and the message for an operation that is accepted in one run and refused in the other.

## Phase 1

- [x] Show both values when two runs of an order differ.
- [x] Say the counts and the option when an OpenAPI import is over the limit, and use `limits` in the importer.
- [x] Update the specs and the changeset.
- [x] Run `bun run verify:fast`.
