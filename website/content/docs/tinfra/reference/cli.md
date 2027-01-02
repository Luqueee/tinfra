---
title: CLI
seoTitle: 'CLI commands, flags and exit statuses | Tinfra'
description: Look up Tinfra CLI commands, flags, generated files and exit statuses.
group: Reference
order: 500
---

The `tinfra` package provides the `tinfra` command. It launches the matching version of `@tinfra/cli` through the invoking package manager (`npm exec`, `pnpm dlx` or `bun x`). The first run needs access to the package registry.

Installing `@tinfra/cli` directly exposes the same command as `tinfra-cli`.

```text
tinfra [--verbose] <command> [options]
```

| Command                         | Does                                        |
| ------------------------------- | ------------------------------------------- |
| [`create demo`](#create-demo)   | Creates a demo project and runs its test    |
| [`add`](#add)                   | Declares a project in `tinfra.config.ts`    |
| [`test`](#test)                 | Starts resources and runs tests             |
| [`doctor`](#doctor)             | Looks for required executables              |
| [`generate`](#generate)         | Writes generated files, or checks them      |
| [`introspect`](#introspect)     | Writes a database schema                    |
| [`compose`](#compose)           | Writes bindings from Compose files          |
| [`discover-web`](#discover-web) | Prints web route evidence                   |
| [`clean`](#clean)               | Removes containers left by interrupted runs |

| Global option  | Meaning                                                       |
| -------------- | ------------------------------------------------------------- |
| `--verbose`    | Debug logging and the stack frames of Tinfra's own errors     |
| `--help`, `-h` | Prints the usage line and starts nothing, wherever it appears |

Run commands from the directory containing `tinfra.config.ts`, except when using `create demo` or `add` to set up a project. Loading the configuration executes its code. Only load projects you trust.

`tinfra test` exits with one of these. When several apply, the first of 130, 3, 2 and 1 wins:

| Exit status | Meaning                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------- |
| 0           | Every test passed                                                                           |
| 1           | A test failed, a check ended `incomplete`, or a resource that had to be used was not        |
| 2           | The configuration or the arguments are wrong, such as a `tinfra.config.ts` that cannot load |
| 3           | A resource, its release or Tinfra failed, or a worker never confirmed its result            |
| 130         | You cancelled it, with `SIGINT` or `SIGTERM`                                                |

A test file that does not compile counts as a failed test, so it exits with 1. Every other command exits with 0, with 1 when it fails, or with 130 when it is interrupted.

An error prints its message and one `caused by:` line per cause. Of an error that Tinfra did not create, only its name, code and position are printed, because its message can hold a secret:

```text title="Output"
[error] Cannot load /app/tinfra.config.ts: it failed while it was evaluated
  caused by: ReferenceError at tinfra.config.ts:3:16
```

The position is left out when it is not certain; Bun gives none for an error thrown by a configuration file. Code that calls Tinfra gets the original error, whole, in `cause`.

## create demo

```text
tinfra create demo
```

`create demo` creates `./tinfra-demo` and runs its test with `node:test`. It installs dependencies with the package manager that launched the command (npm, pnpm or Bun), with install scripts disabled. The command accepts no options.

If the destination exists, the command stops with `Cannot create demo: <path> already exists; nothing was overwritten`.

## add

```text
tinfra add <path> [--yes] [--run=local|container]
```

| Argument          | Meaning                                                                            |
| ----------------- | ---------------------------------------------------------------------------------- |
| `<path>`          | The project to declare, relative to the current directory; `.` for the current one |
| `--yes`           | Writes without asking. A low-confidence result is reported and not written         |
| `--run=local`     | Starts it as a process                                                             |
| `--run=container` | Builds and runs its Dockerfile                                                     |

`add` inspects files without executing project code. Unless you specify `--run`, it prefers a Dockerfile over a local start command. Libraries and unrecognized projects are left unchanged.

For a supported service, `add` creates or extends `tinfra.config.ts` with one binding named after the directory. If the name is taken, it adds a suffix such as `api-2`. If the command cannot extend the existing configuration, it prints the binding for you to insert manually.

For required environment variables it cannot supply, `add` can write the names to `.env.example`. Tinfra doesn't load that file, so you still need to provide the values at runtime.

Without a terminal and without `--yes`, it fails with `tinfra add has a question to ask: run it in a terminal or pass --yes`. See [the walkthrough](/first-test#test-a-service-of-your-own).

## test

```text
tinfra test [--runner=vitest|node:test|bun:test] [--only=<binding>,...] [--generate]
            [--type web] [--output <path>]
            [--logs <dir> [--keep-logs <n>] [--redact <NAME>,...]] [file...]
```

| Option             | Default            | Meaning                                                                                                          |
| ------------------ | ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `--runner=…`       | `vitest`           | The runner. The test file must import the matching adapter. Only the `=` form is accepted                        |
| `--only=a,b`       | all                | Starts only these bindings and what they depend on                                                               |
| `--generate`       | off                | Generates before running                                                                                         |
| `--type web`       |                    | Selects web generation; see [browser testing](/guides/browser)                                                   |
| `--output <path>`  | project setting    | Output root for generated files                                                                                  |
| `--logs <dir>`     | off                | Copies each service log to `<dir>/<run id>/<service>.log` and the runner's output, without colors, to `test.log` |
| `--keep-logs <n>`  | 10                 | Runs to keep in `<dir>`                                                                                          |
| `--redact <NAMES>` | none               | Writes `<NAME>` in place of those environment variables' values in every log file                                |
| `file...`          | runner's discovery | Test files to run                                                                                                |

`test` checks required executables and local generated files before starting resources. Live web observation runs application code and requires interactive consent. It fails without a terminal.

`--logs` writes files at the end of the run, whether the tests pass or fail. Both `--keep-logs` and `--redact` require `--logs`. Without `--redact`, the files can contain secrets.

Redaction applies only to literal values in saved files. It leaves console output and encoded values unchanged and skips values shorter than 8 characters with a warning.

## doctor

```text
tinfra doctor [--only=<binding>,...]
```

`doctor` checks the executables declared in each service's `requires` option without starting any resources. For example, `service({ requires: [{ bin: 'mp3val', hint: 'sudo apt install mp3val' }], … })` declares `mp3val` as a prerequisite.

```text title="Output"
✗ api needs `mp3val` in PATH → sudo apt install mp3val
[error] 1 required executable(s) not found
```

If any executable is missing, `doctor` exits with status 1. Otherwise it prints `All required executables were found`. `tinfra test` performs the same check and reports `missing_binary` on failure.

A `bin` containing a path separator is checked as a path. For a bare name, `doctor` searches the service's literal `env.PATH` if set. It uses the current process's `PATH` when the service omits `PATH` or derives it from resources that haven't started yet. On Windows, the search respects `PATHEXT`.

## generate

```text
tinfra generate [name] [--type web] [--output <path>] [--check]
```

| Argument          | Meaning                                                 |
| ----------------- | ------------------------------------------------------- |
| `name`            | One source binding or generator; all of them if omitted |
| `--type web`      | Web models                                              |
| `--output <path>` | Output root                                             |
| `--check`         | Compares and writes nothing; exits 1 on a difference    |

```text title="Output"
[success] Generated .tinfra/contracts/api.d.mts, .tinfra/contracts/api.mjs, docs/api.json
[success] Generated .tinfra/project.d.mts, .tinfra/project.mjs
[success] Up to date: api
[success] Up to date: project view
```

With no sources it prints `Nothing to generate: this config has no sources`. An unknown name fails with `Unknown source binding or generator: <name>`. See [Generate a contract](/guides/generation).

## introspect

```text
tinfra introspect <name> [--check]
```

`introspect` reads the catalog of database binding `<name>` and writes `.tinfra/<name>/schema.ts`, or `<output>/<name>/schema.ts` when the project sets an [output root](/guides/generation#optional-change-where-files-go). The configuration can import that file by a relative path before it exists. The generated schema describes the database as it exists at inspection time. It doesn't apply changes to the database.

On a new disposable database, Tinfra runs `migrate` once before reading the schema. `--check` compares the result without writing the schema file. It can still run the migration on that disposable database.

If the data might already exist, both forms of `introspect` refuse a configured migration, even with `history: 'migrator'`. Use a disposable database instead. An [`external`](/guides/resources#borrow-what-already-runs) binding has no schema source. Tinfra can read a borrowed resource that supplies its own schema source, but only if it has no migration.

```text title="Output"
[success] Wrote …/.tinfra/db/schema.ts
```

With `--check`, a difference fails with `<path> is out of date. Run tinfra introspect <name>.`, followed by what changed, table by table.

## compose

```text
tinfra compose <name> <file>... [--output <path>] [--check]
```

`compose` derives bindings from one or more Compose files and writes `.tinfra/<name>/infra.ts` without loading the project or starting containers. When checking the generated file, use the same name, input file order and `--output` as the original command.

```sh title="Terminal"
npx tinfra compose stack compose.yaml
npx tinfra compose stack compose.yaml --check
```

```text title="Output"
[success] Wrote …/.tinfra/stack/infra.ts
[success] Up to date …/.tinfra/stack/infra.ts
```

## discover-web

```text
tinfra discover-web
```

The command prints static route evidence for the current directory as JSON and accepts no options. Review `diagnostics` and `conflicts` before choosing routes for [browser tests](/guides/browser). Source files alone cannot confirm which pages a running application serves.

```json title="Output"
{
  "routeEvidence": [],
  "diagnostics": [],
  "conflicts": []
}
```

## clean

```text
tinfra clean
```

`clean` removes managed containers left behind by interrupted runs. It leaves generated files, other containers, remote SSH workspaces and external infrastructure untouched.

The project must register `docker()` or the command fails with `No container platform is registered: tinfra.use(docker())`. On success, it prints `Nothing to remove` or `Removed <n> container(s) left by runs that ended without cleaning up`.

## Run from a checkout

In a clone of the repository, which follows `main` and can differ from the published package, build once and define the command for the current terminal:

```sh title="Terminal"
bun install --frozen-lockfile
bun run build
checkout="$PWD"
tinfra() { node "$checkout/packages/cli/dist/commands/bin.js" "$@"; }
```

The signatures behind these commands are in the [API report](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/tinfra/etc/index.api.md).
