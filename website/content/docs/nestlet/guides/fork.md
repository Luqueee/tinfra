---
title: Fork a prepared machine
seoTitle: Fork a Linux VM for Parallel Workers | Nestlet
description: Set up one machine once, then fork it into independent copies that share nothing you write.
group: Guides
order: 16
---

Prepare one machine, then call `fork` for each worker. A fork boots a new machine from a copy of the source's disk, so it starts with the same files and keeps its own writes.

[nestlet-demo:fork-workers]

## Requirements

- Linux x86-64 with `/dev/kvm`, a Linux host, or a Windows host. macOS hosts cannot fork
- An [SDK](/docs/nestlet/installation#install-the-sdk) or the CLI

## The program

```ts title="main.mts" tab="TypeScript" src="nestlet/fork-workers/main.mts"

```

```python title="main.py" tab="Python" src="nestlet/fork-workers/main.py"

```

```go title="main.go" tab="Go" src="nestlet/fork-workers/main.go"

```

```sh title="main.sh" tab="CLI" src="nestlet/fork-workers/main.sh"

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

```text title="Output" src="nestlet/fork-workers/output/main.mts.txt"

```

## What happened

Each fork starts from the files the base had written, then diverges: `worker-1` never sees `worker-2`'s file, and the base never sees either. A fork boots cold from the disk copy. Running processes, memory and network settings do not carry over, so start services again and ask for a network again if you need one.

An installed host runs 4 machines at once by default, which is why the example uses 3 forks and one base. Change `max_machines` in [host.json](/docs/nestlet/reference/configuration), or queue the work.

## Limits

- A machine on a host bridge cannot be forked.
- A source with mounted volumes needs a volume mode, `shared` or `copy`.
- A fork destroys nothing but itself. The base lives until you destroy it.

## Alternatives

For repeated work from one state across program runs, take a [disk snapshot](/docs/nestlet/concepts/storage) and start machines from it.

## Related

- [Integration tests](/docs/nestlet/guides/integration-tests)
- [Parallel machines](/docs/nestlet/guides/parallel-machines)
- [Storage](/docs/nestlet/concepts/storage)
