---
'tinfra': minor
'@tinfra/cli': minor
---

Tests now choose their bindings while they run. `tinfra test` no longer reads the test files, and a resource starts when a test first asks for it.

- A test reads the names from the first argument of its callback, as in `({ api }) => …`. Callbacks imported from another file and tests registered in a loop now work.
- `needs` is optional when a test has other options, such as a timeout.
- The second argument has `get`, which returns a binding while the test runs: `await get('redis')`. It replaces `use` from the first argument.
- When Tinfra cannot read the names from a callback, the test fails with `needs_required`. Pass `needs`, or destructure the names.
- `.testing({ inferNeeds })` is gone. Remove it from your project.
- `--only` limits what may start. It no longer starts anything on its own.
- The start of a resource now counts against the time limit of the test that waits for it: the first one that asks, or every one with `fresh: 'test'`. If it takes more than the 5 seconds that Vitest and Bun allow, raise `testTimeout`, or pass `{ timeout: 60_000 }` to those tests.
