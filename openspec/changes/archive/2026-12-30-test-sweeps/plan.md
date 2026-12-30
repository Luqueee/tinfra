# Run independent checks over one scenario with `sweep()`

The maintainer approved one addition: an integration test that shares an expensive scenario (a running stack) across many independent checks wants every finding in one run, not only the first. The `labs` project hand-rolls this; `sweep()` generalises it. Expected-failure (`known`) support and soft expectations stay out of scope.

## Phase 1 — Helper

- [x] `sweep(options?)` in `runtime/sweep.ts`, with no dependency on a test runner, returning `{ steps, run, finish }`. `run` awaits the body (a synchronous throw counts as a rejection), records `{ name, ok, error? }` and never rethrows; `finish` prints the summary and throws an `AggregateError` of the step errors (a non-`Error` value is wrapped in an `Error`; the step keeps the original) with message `N of M steps failed: a; b`; tools that print the cause chain show each failure. Zero steps or all passing do not throw.
- [x] Decisions: step names may repeat; `run` after `finish` is allowed and a later `finish` summarises every step; `run` calls must be awaited one at a time (they share one ordered list, there is no queue). Lines keep the `labs` format and go to `console.log` by default, which Vitest shows in the test output (`tinfra test --logs` copies the logs of services and jobs only, not test output); `log` replaces the sink.
- [x] Exported from `tinfra/vitest`, the entry the maintainer chose, as a re-export: the entry only gains names, `vitest` stays a `Runner`.

## Phase 2 — Proof and docs

- [x] Unit tests: all pass, failure continues, summary lines, aggregate message and causes, non-`Error` throw, synchronous throw, truncation, custom `log`, default `console.log`, zero steps, repeated names and `run` after `finish`.
- [x] Public surface (approved by the maintainer in the request): `sweep`, `Sweep`, `SweepStep`, `SweepOptions` from `tinfra/vitest`. The distribution consumer covers them at type and runtime level; the API report is regenerated.
- [x] Document it in the package README and the `tinfra/vitest` reference summary.
