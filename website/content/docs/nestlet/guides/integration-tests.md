---
title: Integration tests
seoTitle: Integration Tests in Disposable Linux VMs | Nestlet
description: Prepare one machine per test file and give each test its own fork of the disk.
group: Guides
order: 18
---

Prepare a machine once per test file, then give each test its own fork. Every test starts from the same files, and none can see another's changes.

## The tests

```ts title="main.test.mts" tab="TypeScript" src="nestlet/integration-tests/main.test.mts"

```

```python title="test_main.py" tab="Python" src="nestlet/integration-tests/test_main.py"

```

```go title="main_test.go" tab="Go" src="nestlet/integration-tests/main_test.go"

```

Run them:

```sh title="Terminal" tab="TypeScript"
node --test main.test.mts
```

```sh title="Terminal" tab="Python"
python test_main.py
```

```sh title="Terminal" tab="Go"
go test -v
```

```text title="Output (node --test)" src="nestlet/integration-tests/output/main.test.mts.txt"

```

## How it is set up

The one-time setup runs in a hook: `before` in `node:test`, `setUpModule` in `unittest`, `TestMain` in Go. Each test forks from that machine and destroys its fork. Python shares one event loop through `asyncio.Runner`, because a machine belongs to the loop that started it.

A fork copies the disk, not the processes. If a test needs a database running, start it inside the fork, then poll until it accepts connections.

An installed host caps running machines at 4 by default, so keep tests in one file sequential or raise the limit.

## Nestlet and Tinfra

[Tinfra](/docs/tinfra) wires services and test resources for TypeScript integration tests. It is a separate project; Nestlet works without it, and it works without Nestlet. The published `@tinfra/workspaces` 0.6.1 pins `nestlet` 0.3.0 as a peer dependency and has not been verified with later Nestlet releases, so this guide uses Nestlet alone.

## Related

- [Fork a machine](/docs/nestlet/guides/fork)
- [Parallel machines](/docs/nestlet/guides/parallel-machines)
- [Who destroys a machine](/docs/nestlet/concepts/ownership)
