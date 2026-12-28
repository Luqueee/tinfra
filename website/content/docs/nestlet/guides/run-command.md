---
title: Run a command
seoTitle: Run a Disposable Linux VM from Node.js, Python or Go | Nestlet
description: Run one command in a new Linux machine from Node.js, Python, Go or the shell, then destroy the machine.
group: Guides
order: 10
---

Start a machine from an OCI image, call `exec` with your command, read the exit code and output, and destroy the machine. Nestlet does this from TypeScript, Python, Go or the `nestlet` CLI, and every command runs under the machine's own Linux kernel.

[nestlet-demo:disposable-machine]

## Requirements

- Linux x86-64 with `/dev/kvm` for the embedded engine, or an [installed host](/docs/nestlet/installation) on macOS or Windows
- The [SDK for your language](/docs/nestlet/installation#install-the-sdk), or the CLI with a running host
- Internet access for the first image pull

## The program

```ts title="main.mts" tab="TypeScript" src="nestlet/run-command/main.mts"

```

```python title="main.py" tab="Python" src="nestlet/run-command/main.py"

```

```go title="main.go" tab="Go" src="nestlet/run-command/main.go"

```

```sh title="main.sh" tab="CLI" src="nestlet/run-command/main.sh"

```

Run it:

```sh title="Terminal" tab="TypeScript"
node main.mts
```

```sh title="Terminal" tab="Python"
python main.py
```

```sh title="Terminal" tab="Go"
go run main.go
```

```sh title="Terminal" tab="CLI"
sh main.sh
```

```text title="Output" src="nestlet/run-command/output/main.mts.txt"

```

The first run also prints `nestletd: pulling ...` lines on standard error while the engine downloads the image.

## What happened

The engine pulled `alpine` from Docker Hub if it was not cached, turned the image into a disk, booted a virtual machine from it and waited until Nestlet's agent inside the guest answered. A string passed to `exec` runs through the guest's shell; an array is passed as an argument list. A nonzero exit code is a normal result, so check it before you use the output.

The machine is destroyed when the `await using` or `async with` block ends, and by the deferred `Destroy` in Go. That also happens when your code throws. The CLI script removes its machine with `trap`.

## Limits

`exec` waits for the command and keeps output in memory. By default it stops a command after 60 seconds and keeps 64 KiB of each stream; the maximums are 600 seconds and 1 MiB. For servers, long jobs or large output, use `spawn`, shown in the [TypeScript](/docs/nestlet/typescript#processes-and-streaming), [Python](/docs/nestlet/python#processes-and-streaming) and [Go](/docs/nestlet/go#processes-and-streaming) guides.

The image's `ENTRYPOINT` and `CMD` do not run when you start a machine from the SDKs. See [OCI images](/docs/nestlet/guides/images#run-the-images-own-command).

## When it fails

- `embedded runtime needs accessible /dev/kvm`: fix [KVM access](/docs/nestlet/troubleshooting#kvm-is-not-accessible).
- `resource-exhausted`: too many machines or image pulls at once. See [parallel machines](/docs/nestlet/guides/parallel-machines).
- `deadline-exceeded`: the command ran past its timeout. See [errors](/docs/nestlet/reference/errors).

## Related

- [Files](/docs/nestlet/guides/files)
- [Network access](/docs/nestlet/guides/networking)
- [machine.exec() reference](/docs/nestlet/reference/machine-exec)
- [Who destroys a machine](/docs/nestlet/concepts/ownership)
