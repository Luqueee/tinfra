---
title: Go SDK
seoTitle: Run Linux VMs From Go | Nestlet
description: Start and drive Linux virtual machines from Go programs with the sdks/go module.
group: SDKs
order: 50
languages: [go]
---

The Go module `github.com/Luqueee/nestlet/sdks/go` starts a Linux virtual machine from your program, runs commands in it and destroys it. An embedded build on Linux x86-64 links the engine into your binary; other systems connect to an [installed host](/docs/nestlet/installation).

## Install

```sh title="Terminal"
go mod init example
go get github.com/Luqueee/nestlet/sdks/go/src
```

Import `nestlet "github.com/Luqueee/nestlet/sdks/go/src"`. It needs Go 1.26 or later. The embedded build needs cgo, adds about 130 MiB of build inputs, and does not download anything or need `nestletd` when it runs.

## Quickstart

```go title="main.go" src="nestlet/run-command/main.go"

```

```sh title="Terminal"
go run main.go
```

```text title="Output" src="nestlet/run-command/output/main.go.txt"

```

## Lifecycle

`nestlet.Start(ctx, image, configure...)` boots a machine on a shared embedded engine; `StartSnapshot` and `StartSystem` start from a disk. The function you pass configures a builder: `Cpus`, `MemoryMiB`, `Network`, `Forward`, `Mount`.

Destroy the machine yourself: `defer machine.Destroy(context.WithoutCancel(ctx))`, so cleanup still runs when the context is cancelled. `Stop` and `Restart` power it off and on.

`nestlet.Connect(ctx)` opens a client that owns its machines, images, volumes and snapshots, and `Close` destroys what it holds. `nestlet.Dial(path)` connects to an installed host instead; the Go SDK never reads `NESTLET_SOCKET`. A detached machine is made with `Client.CreateMachine`.

## Run commands

`machine.Exec(ctx, nestlet.Argv(...), options)` or `nestlet.Shell("...")` returns `Stdout`, `Stderr`, `ExitCode` (a pointer, nil when a signal ended the process), `Signal` and truncation flags. `ExecOptions` sets `TimeoutMs` and `MaxOutputBytes`.

## Processes and streaming

```go title="main.go" src="nestlet/processes/main.go"

```

```text title="Output" src="nestlet/processes/output/main.go.txt"

```

`Spawn` returns a process with `Stdout()` and `Stderr()` readers, `Wait()` and `Close()`.

### Standard input and terminals

Set `ProcessOptions{Stdin: true}`, write to `Stdin()` and close it. Set `Terminal: &nestlet.TerminalSize{Rows: 30, Cols: 100}` for a pseudo-terminal, and call `Resize` later. `Env`, `Cwd` and `User` are options too.

## Networking

Call `b.Network(nestlet.NAT())` and `b.Forward(8000)`. `machine.Forward().Port` is the chosen host port.

```go title="main.go" src="nestlet/http-server/main.go"

```

## Files

`machine.Files()` has `Write`, `Upload` and `Read`. Guest paths are absolute and the parent directory must exist. See [copy files](/docs/nestlet/guides/files).

```go title="main.go" src="nestlet/files/main.go"

```

## Snapshots and forks

`machine.Fork(ctx, options)` boots a copy of the disk. `machine.Snapshot(ctx, name, nil)` saves it; `Remove` deletes it and `nestlet.StartSnapshot` starts from it. Memory snapshots need a system disk. Volumes come from a client; see [volumes](/docs/nestlet/guides/volumes).

```go title="main.go" src="nestlet/fork-workers/main.go"

```

## Errors

Errors are `*nestlet.Error` with `Operation`, `Kind` and `Reason`; match them with `errors.As`. A bad argument is a `*ConfigError`, and `ErrUnsupportedHost` reports a host without the operation.

```go title="main.go" src="nestlet/errors/main.go"

```

```text title="Output" src="nestlet/errors/output/main.go.txt"

```

## Cancellation and timeouts

Every call takes a `context.Context`; cancelling it cancels the call on the host. `ExecOptions.TimeoutMs` bounds a command in the guest.

## Differences from the other SDKs

Go is explicit about the runtime: `Start` and `Connect` are always embedded and `Dial` or `DialTCP` always remote. Go does not support Windows hosts. `DialTCP` has no authentication; do not expose a host socket on a network.

## Reference

The [Go API reference](/docs/nestlet/reference/go-api) lists the full API.

Guides with this language in a tab: [run a command](/docs/nestlet/guides/run-command), [web server](/docs/nestlet/web-server), [files](/docs/nestlet/guides/files), [integration tests](/docs/nestlet/guides/integration-tests). Also see [who destroys a machine](/docs/nestlet/concepts/ownership) and [errors](/docs/nestlet/reference/errors).
