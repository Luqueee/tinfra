# Plan

## Scope and decisions

Add Bun's test runner as a third implementation of the existing `Runner` port, next to `vitest` and `nodeTest`, and let `tinfra test --runner=bun:test` run it. Approved by the maintainer: the public subpath `tinfra/bun-test` exporting `bunTest`, and the runner value `bun:test` in the CLI and in `CommandOptions.runner`.

- **Port:** the in-test `Runner` port needs no change. Like `nodeTest`, `bunTest` reads the outputs from `TINFRA_OUTPUTS`. `bun:test` takes `(name, fn, options)` rather than `(name, options, fn)`, and the adapter maps the order.
- **Isolation:** the port requires one set of scopes per file. `tinfra test` starts `bun test --isolate`, which gives each file its own global object and module registry.
- **Adapters on both sides:** the in-test runners live in `runtime/execution/runners/{vitest,node,bun}/`, each with the same files (`runner.ts`, `index.ts`). Code they share (`outputs.ts`, `sweep.ts`) sits outside the adapter folders. The command side gets a `Launcher` port (`project/test-run/launchers/model.ts`) with one adapter per runner (`launchers/{vitest,node,bun}/launch.ts`), looked up in `launchers/registry.ts`. No code branches on the runner name. `node` and `bun` share `launchers/process.ts`: a child process over the planned files, with `TINFRA_OUTPUTS`. Adding a runner means one adapter folder and one registry entry.
- **Inferred needs with Bun:** as the `node:test` loader does, a generated `--preload` registers a `Bun.plugin` that serves each file with its inferred `needs`, so `test(name, fn)` works without `needs`.
- **File names:** `test-run/test.ts` and `test-plan.ts` become `command.ts` and `plan.ts`, so editors and runners don't take them for tests.
- **Node stays the default:** published code runs on Node. `tinfra/bun-test` is the only module that imports `bun:test`, and nothing else imports it. Its types come from Bun's `bun:test` declarations alone, without Bun's globals, so the rest of the package is still type-checked as Node code.
- **Bun missing:** `tinfra test --runner=bun:test` fails before acquiring anything if `bun` is not on the `PATH`.

## Phase 1: Runner adapter and process launcher

**Contracts:** `tinfra/bun-test` exports `bunTest: Runner<BunTestOptions>`; `CommandOptions.runner` accepts `'bun:test'`; the CLI accepts `--runner=bun:test`. The API reports are updated for maintainer review.

**Tests:** adapter tests (argument order, `skip`/`only`, `afterAll`, outputs parsing and invalid `TINFRA_OUTPUTS`); launcher tests for both process runners (command, file patterns, filters, exit status, missing `bun`); CLI parsing and usage; an `examples/bun-test` project run end to end with `example:bun-test`; `verify:fast`, `check:api`, `test:distribution`.

- [x] 1.1 Add `tinfra/bun-test` with `bunTest`, its package export, build entry, registry entry point and API report.
- [x] 1.2 Merge the `node:test` launch path into one process-runner launcher and add `bun:test` to it, the options model, the CLI and its usage.
- [x] 1.3 Add `examples/bun-test` and `example:bun-test`, and document the runner where `node:test` is documented.
- [x] 1.4 Verify.

With Bun 1.5.0 on Linux: `test:unit` passed (1408 tests), along with `test:distribution`, `example:bun-test`, `example:node-test`, `example:object` and the website build. Every `verify:fast` check other than the tests also passed. Two runs of the full suite each had one timeout from a load-sensitive test that passes on its own.
