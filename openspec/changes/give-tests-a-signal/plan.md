# Give tests a signal

## Scope and decisions

A test declared with `t.test(runner)` got its bindings and nothing else, so it could not pass the signal of the runner to `atOnce` or `fetch`, and that work went on after a timeout. The maintainer approved a second argument with `signal` on 2026-12-29.

- **Second argument, not a binding.** A project may already have a binding called `signal`.
- **Always present.** A test can pass it on without asking which runner it has. When the runner gives none, it never aborts.
- **The port stays compatible.** `RunnerTest` calls the body with an optional context, so an adapter that ignores it still works.

What each runner gives, measured with a test that times out: Vitest and `node:test` pass a context whose `signal` aborts; `bun:test` passes nothing. The Bun adapter therefore makes the signal from the `timeout` of the test. A timeout set for the whole run, with `bun test --timeout`, is not visible to it.

**Not in this change:** other parts of the context of a runner, such as its name or its annotations.

## Phase 1

- [x] Add `TestContext` and pass it from `RunnerTest` to the body, with `needs` and without it.
- [x] Forward it in the `node:test` adapter and make it in the `bun:test` one. Vitest needs no change.
- [x] Update the spec, the runners guide, the API report and the changeset.
- [x] Run `bun run verify:fast`.
