---
title: TypeScript SDK
seoTitle: Run Linux VMs From Node.js With TypeScript | Nestlet
description: Start and drive Linux virtual machines from Node.js with the nestlet package.
group: SDKs
order: 40
languages: [typescript]
---

The `nestlet` npm package starts a Linux virtual machine from your Node.js program, runs commands in it and destroys it. On Linux x86-64 it brings its own engine; on an Apple Silicon Mac or Windows it connects to an [installed host](/docs/nestlet/installation).

## Install

```sh title="Terminal"
npm install nestlet
```

Node.js 24 or later runs `.mts` files directly and supports `await using`. The package is ESM and ships its declarations. npm 11 may warn that `protobufjs` has an install script it did not run; the SDK does not need it.

## Quickstart

```ts title="main.mts" src="nestlet/run-command/main.mts"

```

```sh title="Terminal"
node main.mts
```

```text title="Output" src="nestlet/run-command/output/main.mts.txt"

```

## Lifecycle

`Machine.start(source, options)` boots a machine from an image (`{ image }`), a disk snapshot (`{ snapshot }`), an `Image` handle or a system disk. Options include `name`, `cpus` (default 1), `memory` (bytes or a string such as `"2GB"`, default 512 MiB), `network`, `forward` and `mounts`.

`await using` calls `destroy()` when the block ends. `stop()` powers a machine off and keeps its disk, and `restart()` boots it again. A machine started with `Machine.start` belongs to your program. `Machine.create` accepts lease and detached ownership on an installed host; see [ownership](/docs/nestlet/concepts/ownership).

## Run commands

`machine.exec(command, { timeoutMs, maxOutputBytes })` resolves with `stdout` and `stderr` bytes, `exitCode` or `signal`, and truncation flags. An array is passed as the argument list; a string runs through the guest's shell. The [`machine.exec()` page](/docs/nestlet/reference/machine-exec) has every field.

## Processes and streaming

```ts title="main.mts" src="nestlet/processes/main.mts"

```

```text title="Output" src="nestlet/processes/output/main.mts.txt"

```

`spawn` returns as soon as the process starts. `stdout` and `stderr` are async iterables, `exited` resolves with the exit status and `kill()` ends the process. A process handle disposes with `await using`.

### Standard input and terminals

Pass `stdin: true` and write to `process.stdin`, then call `end()`. Pass `terminal: { rows, cols }` for a pseudo-terminal, and `resize` to change its size. `env`, `cwd` and `user` are options too.

## Networking

Pass `network: Network.nat()`, and `forward` to publish a guest port on `127.0.0.1`. `machine.forward.port` is the chosen host port.

```ts title="main.mts" src="nestlet/http-server/main.mts"

```

## Files

`machine.files` has `write`, `upload` and `read`. Guest paths are absolute and the parent directory must exist. See [copy files](/docs/nestlet/guides/files).

```ts title="main.mts" src="nestlet/files/main.mts"

```

## Snapshots and forks

`machine.fork({ name })` boots a copy of the disk. `machine.snapshot(name)` saves the disk until you remove it with `Snapshot.remove`; `Machine.start({ snapshot })` starts from it. A snapshot of memory needs a system disk. Volumes need one long-lived `createNestletClient()`; see [volumes](/docs/nestlet/guides/volumes).

```ts title="main.mts" src="nestlet/fork-workers/main.mts"

```

## Errors

Failures are `MachineError` with a `kind` such as `deadline-exceeded`, `file-not-found` or `resource-exhausted`. Invalid arguments throw `MachineConfigError` before anything is sent, and a runtime that cannot start throws `HostSetupError`. A nonzero exit is not an error.

```ts title="main.mts" src="nestlet/errors/main.mts"

```

```text title="Output" src="nestlet/errors/output/main.mts.txt"

```

## Cancellation and timeouts

`exec` takes `timeoutMs` and no abort signal. To cancel work, start it with `spawn(argv, { signal })` and abort the signal, which kills the process in the guest.

## Differences from the other SDKs

Durations are milliseconds. TypeScript is the only SDK that works with a Windows host.

## Reference

The [TypeScript API reference](/docs/nestlet/reference/typescript-api) lists every export.

Guides with this language in a tab: [run a command](/docs/nestlet/guides/run-command), [web server](/docs/nestlet/web-server), [files](/docs/nestlet/guides/files), [integration tests](/docs/nestlet/guides/integration-tests). Also see [who destroys a machine](/docs/nestlet/concepts/ownership) and [errors](/docs/nestlet/reference/errors).
