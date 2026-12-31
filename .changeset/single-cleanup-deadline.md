---
'tinfra': minor
---

Cleaning up now has one deadline for everything a session owns: 60 seconds by default, or what `tinfra.configure({ cleanupTimeoutMs })` sets. A release that does not finish in time fails the run and names what was not released, also when nothing else keeps the process alive. Releases that do not depend on each other run at the same time, and `project.test` gives the runner's `afterAll` hook 5,000 ms more than the deadline, so that the failure of Tinfra arrives first.

- `tinfra.configure(settings)` returns a new project with the setting. `cleanupTimeoutMs` is a positive integer of at most 2,147,478,647.
- When something fails to open and releasing what was opened fails too, the `AggregateError` now keeps the original failure first, as its `cause`, followed by each release failure in one flat list. A release failure on its own is thrown as it is.
- `start` and `session` stopped by their `signal` now reject with the signal's reason instead of an internal interrupt error, after releasing what they had opened.
- A custom `Runner` receives that timeout as the second argument of `afterAll`.
- `withSession` no longer waits without a limit: its `cleanupTimeoutMs` defaults to 60,000 ms, and a value that is not a whole number of milliseconds a timer can wait for is a `RangeError`.
