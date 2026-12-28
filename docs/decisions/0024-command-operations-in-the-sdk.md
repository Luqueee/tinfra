# 0024 — Command operations in the SDK

Status: accepted.

## Context

An assistant or a script that sets up a project needs every action of the `tinfra` command without installing `@tinfra/cli`, starting a process or parsing terminal text. Most actions were already functions of `tinfra`; `add` and `create demo` existed only inside the CLI, and `@tinfra/kit` re-exported none of them.

## Decision

- **Every CLI operation is a function of `tinfra`.** The CLI parses arguments, calls it and renders the result. A library call never prints, prompts, sets `process.exitCode` or reads the CLI's environment variables: questions arrive through `ask`, progress through `onEvent` and `onOutput`, cancellation through `signal`, and failures as `KitError` with stable codes.
- **`@tinfra/kit` re-exports the same functions**, without wrappers, so there is one behavior and one place to fix it. Importing either package loads no operation until it is called.
- **New public names:** `addProject` with `AddOptions`, `AddResult`, `AddQuestion`, `AddChoice`, `AddEvent`, `AddDecision` and `AddPort`; `createDemo` with `DemoOptions`, `DemoResult` and `DemoManager`. A question is data with choices and a default, so a caller can answer it without matching its wording. `composeInfra` accepts a `signal`.
- **No new module.** `add` and `create demo` move into the existing `tinfra/project/setup` module; no new package, public subpath or registry module.
- **Direction:** `@tinfra/cli` → `tinfra` ← `@tinfra/kit`. `tinfra` imports neither.
- `create demo` is `createDemo` followed by `testProjects({ cwd, runner: 'node:test', files: ['greeting.test.ts'] })`; callers compose it the same way.

A test maps every command and behavioral flag of the CLI usage text to an operation and option, and fails when one has no row or `tinfra` and Kit differ.

## Alternatives rejected

- **Kit owns the logic.** The CLI would depend on Kit, or `add` would exist twice; `tinfra` users would need another package for an action of the `tinfra` command.
- **Kit spawns the CLI.** It needs the CLI installed, turns results and errors into text to parse, and cannot take questions or cancellation as functions and signals.

## Consequences

The question and event shapes are public API: changing them follows the release rules. The CLI may change its wording freely.
