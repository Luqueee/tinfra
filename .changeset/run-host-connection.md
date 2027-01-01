---
'tinfra': minor
---

Test workers now ask the host of the run for what they need, and a file run without `tinfra test` works for tests that list `needs`: it starts and stops what those tests use.

If you write your own test runner or use `runtime.host`, change this:

- `Runner.outputs()` is now `Runner.connection()`. Return the string that your host gave you.
- `Host.outputs` is now `Host.connection`. Pass that string to the workers. It is a secret.
- `runtime.session(names, { outputs })` is now `runtime.session(names, { connection })`.
- `runtime.host(names)` no longer starts anything by itself. `names` is what workers may ask for. To start resources before the workers, pass `{ preload: names }`.
- The `SessionOutputs` type is gone.
