# Keep the real error and leave nothing behind

Four confirmed bugs. A component whose ready message was rejected could show one of its output values in the log tail of the error. A cleanup error replaced the error of the test or callback that had already failed. `generate` wrote one binding before rejecting a handwritten `contract.ts` of a later one. A cut or cancelled start of `sshDocker` left its container on the host.

Only the second changes a specification (`environment-lifecycle`). The other three restore requirements that already exist: values are never shown, `generate` rejects conflicts before any output, and an owned container is removed. When the body and the cleanup both fail, the thrown error is now an `AggregateError` whose first member and `cause` are the original one; with a single failure nothing changes.

## Phase 1 — Fix the four bugs

- [x] Redact the values of a ready message even when it is rejected, without exposing them as outputs; test a missing and an undeclared output.
- [x] Throw both errors when the body and the cleanup fail, in tests with and without `needs`, `run` and a stack that was opening; test one failure and two.
- [x] Check ownership of `contract.ts` while planning a write; `generate --check` still lists it as stale. Test a file and a symbolic link.
- [x] Start `sshDocker` with `docker create` under a name chosen by Tinfra, then `docker start`, so a cut or cancelled start removes the container.
