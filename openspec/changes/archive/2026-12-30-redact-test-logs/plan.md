# Keep the test output and redact secrets in kept logs

`tinfra test --logs` keeps the service logs but not what the test runner printed, and it copies everything as printed. Projects that need both wrap the CLI to capture its output and to replace secrets by hand. Both belong in the tool.

## Phase 1 — `test.log` and `--redact`

- [x] With `--logs`, write what the test runner printed, stdout and stderr in arrival order and without ANSI sequences, to `<dir>/<run id>/test.log`. The console output is forwarded unchanged.
- [x] `--redact <NAME>,...` (only next to `--logs`, a field `redact` of `TestOptions.logs`): replace the value of each named environment variable by `<NAME>` in every file written. Longer values are replaced first, so a value that contains another is redacted whole. Values shorter than 8 characters are not redacted (they match ordinary text and would spoil the logs) and the name is reported through `onWarning`; the value is never printed or stored.
- [x] Files and the test output are redacted whole at the end of the run, so a secret split across two chunks is found. The cost is that the test output is held in memory until then.
- [x] Without `--logs` nothing is recorded or redacted. A resource named `test` writes `test_.log` so it never overwrites `test.log`.
- [x] Public surface: the `redact` field of `TestOptions.logs` and the `--redact` flag. Approved by the maintainer.
- [x] Unit tests for the redactor, `keepLogs` and the capture; an end-to-end run of `tinfra test --logs --redact` in a throwaway project.

## Open questions

- Only the literal value is found. A secret printed JSON-escaped, URL-encoded or base64 is not. Should `--redact` also match those forms?
- Names are environment variables of the `tinfra` process. Should resource inputs (values declared in `tinfra.config.ts`) be nameable too?
- The test output is buffered in memory until the run ends, so a killed process (`SIGKILL`) leaves no `test.log`, like the service logs. Stream it to a redacted file if that matters.
