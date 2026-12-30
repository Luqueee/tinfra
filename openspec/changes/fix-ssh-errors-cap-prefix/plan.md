# Keep SSH commands out of errors and reject the CAP_ prefix

Both requirements already exist and the code did not meet them. 'Clean up SSH Docker workspaces and keep commands out of errors' in workspace-runtimes: when `ssh` failed without a message of its own, or a start was cancelled, the error held the command, which includes the values of `env`. 'Restrict capabilities' in container-infrastructure: `capAdd` and `capDrop` accepted names with the `CAP_` prefix.

## Phase 1 — Meet the existing requirements

- [x] Build SSH errors from the exit code, signal or abort reason, never from the `execFile` error.
- [x] Reject an argument with a null byte before `execFile` repeats it.
- [x] Reject capability names with the `CAP_` prefix.
- [x] Add tests that fail without these changes.
