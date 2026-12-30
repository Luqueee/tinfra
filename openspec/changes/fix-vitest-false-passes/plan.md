# Pass only a confirmed Vitest run

`tinfra test` could finish green when Vitest had failed or never ran the tests: a thrown empty value was taken as no error, exit code 0 was enough to pass, and a large error was lost on its way to the command.

## Decisions

1. **Success is explicit:** the Vitest process sends one final outcome after it has shut down. Without one, exit code 0 is a failure. The outcome carries an identifier of the run, so a message from project code does not count as one.
2. **Bounded messages:** an error message is cut at 64 KiB of UTF-8, without splitting a character, and delivery is awaited.
3. **No new time limit.** A shutdown that never settles, or a handle that keeps the process alive, still hangs as before.
4. **`node:test` and `bun:test` are unchanged.** Their launcher relays the exit code of the runner itself, so a test that calls `process.exit(0)` can still end their run early.
5. **Planning is unchanged.** Tinfra also loads `vitest.config.*` in its own process to find the resources of the tests. A config that calls `process.exit(0)` there still ends the command with code 0.

## Phase 1 — Confirm the result

- [x] Keep every thrown value of the run and the shutdown, send the outcome before disconnecting and require it in the command.
