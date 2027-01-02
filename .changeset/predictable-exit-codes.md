---
'tinfra': minor
'@tinfra/cli': minor
---

Breaking: `tinfra test` now exits with a code that says what failed, and no longer prints messages of errors that Tinfra did not create.

| Exit status | Meaning                                                        |
| ----------- | -------------------------------------------------------------- |
| 0           | Every test passed                                              |
| 1           | A test failed or a check ended `incomplete`                    |
| 2           | The configuration or the arguments are wrong                   |
| 3           | A resource, its release or Tinfra failed, or a worker was lost |
| 130         | Cancelled                                                      |

When several apply, the first of 130, 3, 2 and 1 wins. Before, every failure exited with 1; other commands still do.

- A foreign error shows its name, code and position, as in `caused by: ReferenceError at tinfra.config.ts:3:16`, also with `--verbose`. Its message can hold a secret; code that calls Tinfra still finds the whole error in `cause`.
- URL credentials and bearer tokens are masked in what the CLI prints.
- `TinfraError.diagnose(value)` returns a bounded, data-only description of any failure, safe to send to another process.
