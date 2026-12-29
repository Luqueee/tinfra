# Count what a typed client answers as refused

## Scope and decisions

The first use of `atOnce` in a real project (five known races of a private Go service) found that it does not see a refusal reported by Tinfra's own typed client. `client.result()`, `client.raw()` and the generated clients answer a 4xx with a value that has the `Response` in `response`, and `atOnce` only looked at a bare `Response`. Every such refusal counted as accepted. In the worst case a scenario whose requests all got 401 passed, because both orders and every attempt left the same.

`survives` uses the same rule for `run` and had the same defect, so both change.

- The fact that decides is the `Response`: the returned value, or its `response` when that is a `Response`. `ok` alone is not enough, because an application's own object may have an `ok` that means something else.
- One line in each module. They may only share `tinfra/runtime/resources`, which has nothing to do with HTTP.
- No new API. A test that passed only because a refusal was not seen can now fail, so the change is a minor version of a preview.

## Phase 1

- [x] Read the `Response` of a typed client in `atOnce` and `survives`, with tests that use the real client.
- [x] Update the specs, the comments of the public types, the API report, the README, the guides and the changeset.
- [x] Run `bun run verify:fast`.
