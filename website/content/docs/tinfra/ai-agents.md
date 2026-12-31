---
title: 'Use Tinfra from a coding agent'
description: 'Configure and verify integration tests from a coding agent, with explicit boundaries for inspecting files, executing code and collecting logs.'
group: Get started
order: 28
seoTitle: 'Set up and verify integration tests from a coding agent | Tinfra'
---

Tinfra manages the services and databases used by TypeScript integration tests. Vitest, `node:test` or `bun:test` still runs the tests and reports the assertions. Check the project's [requirements](/requirements) before installing packages or starting infrastructure.

## Install the matching versions

For a Vitest project, install the runner and CLI alongside Tinfra:

```sh title="Terminal"
npm install --save-dev tinfra @tinfra/cli vitest@5
```

Use `npm ls tinfra @tinfra/cli` to confirm that `tinfra` and `@tinfra/cli` resolve to the same version.

## 1. Inspect

Read `package.json`, the lockfile and any existing `tinfra.config.ts`. Identify the start script for each service and how it chooses its port.

`tinfra add <path>` inspects the project without running its code. In an interactive terminal, review the detected configuration and decline the write to preview the changes:

```sh title="Terminal"
npx tinfra add .
```

There is no dry-run flag. Without a terminal, the command stops unless you pass `--yes`. For a read-only preview in that environment, use Kit's `inspect` and `manifest.plan`. Once the proposal has been reviewed, apply it on a clean Git working tree and check both the diff and the list of new files:

```sh title="Terminal"
npx tinfra add . --yes
git diff
git status --short
```

For scripted setup, [`@tinfra/kit`](/guides/kit) exposes `inspect`, `manifest.plan`, `validate`, `write` and `probe`. `probe` runs project commands, so allow them by name.

## 2. Configure

Loading `tinfra.config.ts` executes code. Review the file and its imports before running commands that load the project.

Declare only the bindings the tests use. Use `listen: { env: 'PORT' }` to give the service a free port and `ref` to pass an output from one binding to another. Check option names and types in the reports linked from the [public API](/reference/api).

## 3. Generate

Choose the command that matches the project's input. Use the generated schema or contract rather than guessing operation names or writing files under `.tinfra/` by hand.

| Input                                     | Command                                 | What to check                                                                                                 |
| ----------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Supported HTTP source or OpenAPI document | `npx tinfra generate api`               | [Import the generated contract](/guides/generation) and use its operation names.                              |
| Database with migrations                  | `npx tinfra introspect db`              | Run against a disposable database. Use the generated schema to type the client.                               |
| Existing Compose stack                    | `npx tinfra compose stack compose.yaml` | Match the stack name to the config.                                                                           |
| Live browser binding                      | `npx tinfra test --generate`            | [Review the command and target](/guides/browser) with the operator. Observation requires interactive consent. |

Review generated changes before committing. An offline `--check` can detect drift in generated files, but it cannot confirm what a live browser would observe. Database introspection still needs a database to read.

## 4. Execute

Match the adapter imported by the test to the runner selected on the command line:

| Runner | Import in the test                 | Command                              |
| ------ | ---------------------------------- | ------------------------------------ |
| Vitest | `vitest` from `tinfra/vitest`      | `npx tinfra test`                    |
| Node   | `nodeTest` from `tinfra/node-test` | `npx tinfra test --runner=node:test` |
| Bun    | `bunTest` from `tinfra/bun-test`   | `npx tinfra test --runner=bun:test`  |

To limit startup to two bindings and their dependencies, pass `--only=a,b`.

## 5. Verify

A passing assertion on an HTTP status can miss a duplicate write. Before reporting success, verify the behavior the change is meant to protect:

- Change one expected value and confirm that the test fails, then restore it.
- Assert on persisted state (rows, keys) as well as status codes.
- For writes that can be retried, check for exactly one record. See [network failures](/guides/network-failures).
- For two different writes that can arrive together, [compare them with both orders](/guides/concurrent-operations).
- Run the generation commands with `--check`.

## 6. Diagnose

Start with the project checks in `doctor`. If the failure occurs during a test, rerun it with verbose output. Save logs only when the console output is insufficient.

```sh title="Terminal"
npx tinfra doctor
npx tinfra --verbose test
npx tinfra test --logs test-logs
```

`--logs` copies service logs and runner output to a directory. Pair `--redact DATABASE_URL` with `--logs` to mask the variable's literal value in those files. Redaction excludes values shorter than eight characters, encoded values and console output. Review logs before sharing them.

See [Diagnose a failed run](/guides/troubleshooting) to narrow down the cause. With `docker()` registered, `npx tinfra clean` removes managed containers left by interrupted runs. It leaves borrowed resources alone.

## Common mistakes

| Mistake                                                     | Correct                                                                                                   |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Importing `vitest` from `tinfra`                            | Import from `tinfra/vitest`                                                                               |
| Importing `service` or `docker` from `tinfra`               | Import from `tinfra/resources` and `tinfra/engines`; see the [public API](/reference/api)                 |
| Running `vitest` directly for a test that receives bindings | `npx tinfra test`                                                                                         |
| Options that do not exist                                   | Check the [API reports](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/packages/tinfra/etc) |
| Assuming no Docker is needed                                | Container, database, cache and Compose resources need it                                                  |
| Different `tinfra` and `@tinfra/cli` versions               | Install the same version                                                                                  |
| Treating `network()` or `atOnce()` as stable                | They are previews whose API can change in a minor version                                                 |

## Limits

Source-based contract generation covers only supported frameworks and patterns. Tinfra supports a subset of Compose keys, and `network()` can inject faults only into HTTP/1.1 calls. In every case, the test author supplies the assertions.

## Runnable examples

[HTTP](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/http), [PostgreSQL isolation](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/database), [containers](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/containers), [Compose](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/compose), [Go checkout](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/go-checkout) and [Kit](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/kit). See [Example projects](/examples/catalog) for requirements.
