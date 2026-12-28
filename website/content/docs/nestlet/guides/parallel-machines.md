---
title: Run machines in parallel
seoTitle: Run Several Disposable Linux VMs in Parallel | Nestlet
description: Start several machines at once, keep within the host limits and clean up when one fails.
group: Guides
order: 17
---

Start one machine per job and wait for all of them, using each language's usual concurrency tool. Stay within the host's machine limit, and pull images first: a host pulls two at a time.

## The program

```ts title="main.mts" tab="TypeScript" src="nestlet/parallel-machines/main.mts"

```

```python title="main.py" tab="Python" src="nestlet/parallel-machines/main.py"

```

```go title="main.go" tab="Go" src="nestlet/parallel-machines/main.go"

```

```sh title="main.sh" tab="CLI" src="nestlet/parallel-machines/main.sh"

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

```text title="Output" src="nestlet/parallel-machines/output/main.mts.txt"

```

## Limits to plan around

- An installed host runs 4 machines at once by default (`max_machines`, 1 to 64). The embedded engine allows 64. One more fails with `resource-exhausted`.
- A third concurrent image pull fails with `resource-exhausted`. Pull before fanning out.
- Each machine takes its own memory, 512 MiB by default, from your computer.

## Failures

`Promise.allSettled`, the `TaskGroup` with `async with`, and the Go `WaitGroup` with a deferred `Destroy` each let every job destroy its own machine before the program reports an error.

## Related

- [Fork a machine](/docs/nestlet/guides/fork)
- [Errors](/docs/nestlet/reference/errors)
- [Configuration](/docs/nestlet/reference/configuration)
