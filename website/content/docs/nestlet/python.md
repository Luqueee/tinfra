---
title: Python SDK
seoTitle: Run Linux VMs From Python With asyncio | Nestlet
description: Start and drive Linux virtual machines from asyncio programs with the nestlet package.
group: SDKs
order: 45
languages: [python]
---

The `nestlet` package on PyPI starts a Linux virtual machine from an asyncio program, runs commands in it and destroys it. On Linux x86-64 with glibc 2.28 or later the wheel brings its own engine, about 63 MB to download; on an Apple Silicon Mac it connects to an [installed host](/docs/nestlet/installation).

## Install

```sh title="Terminal"
pip install nestlet
```

It needs Python 3.11 or later.

## Quickstart

```python title="main.py" src="nestlet/run-command/main.py"

```

```sh title="Terminal"
python main.py
```

```text title="Output" src="nestlet/run-command/output/main.py.txt"

```

## Lifecycle

`Machine.start(image=...)` returns a machine that you use with `async with`. Give `snapshot=` or `system=` instead of `image=` to start from a disk. Options include `name`, `cpus`, `memory` (a string such as `"2GB"`) or `memory_mib`, `network`, `mounts` and `forward`.

The block destroys the machine when it ends. `stop()` powers it off and keeps the disk, and `restart()` boots it again. `detached=True` or `lease=True` let a machine outlive the client on an installed host; the embedded engine refuses them.

One client shares an engine between machines and gives you images, volumes and snapshots: `async with nestlet.connect() as client`, then `client.machines.start(...)`. Use a client on the event loop where you first used it, and create it after `os.fork()`, not before.

## Run commands

`await machine.exec(command, timeout=, max_output_bytes=)` returns `exit_code`, `stdout`, `stderr` and truncation flags. A list is passed as the argument list; a string runs through the guest shell.

## Processes and streaming

```python title="main.py" src="nestlet/processes/main.py"

```

```text title="Output" src="nestlet/processes/output/main.py.txt"

```

`machine.spawn(argv)` is an async context manager. `stdout.read()` or `async for` reads output, `wait()` returns the exit status and `kill()` ends the process.

### Standard input and terminals

Pass `stdin=True`, `write` to `process.stdin` and `close()` it. Pass `terminal=TerminalSize(rows=30, cols=100)` for a pseudo-terminal. `env`, `cwd` and `user` are options too.

## Networking

Pass `network=Network.nat()`, and `forward=8000` to publish a guest port on `127.0.0.1`. `machine.forward.port` is the chosen host port; `forward` is `None` without one.

```python title="main.py" src="nestlet/http-server/main.py"

```

## Files

`machine.files` has `write`, `upload` and `read(path, max_bytes=)`. Guest paths are absolute and the parent directory must exist. See [copy files](/docs/nestlet/guides/files).

```python title="main.py" src="nestlet/files/main.py"

```

## Snapshots and forks

`machine.fork(name=)` boots a copy of the disk. `machine.snapshot(name)` saves it until `client.snapshots.remove(name)`. `snapshot(name, memory=True)` needs a system disk. Volumes live in `client.volumes`; see [volumes](/docs/nestlet/guides/volumes).

```python title="main.py" src="nestlet/fork-workers/main.py"

```

## Errors

`OperationError` carries a `kind` such as `deadline-exceeded` or `file-not-found`. `ConfigError` reports a bad argument, and `EngineError` an embedded engine that cannot start. All derive from `NestletError`. Messages leave out host text that may name private paths.

```python title="main.py" src="nestlet/errors/main.py"

```

```text title="Output" src="nestlet/errors/output/main.py.txt"

```

## Cancellation and timeouts

Cancelling the task that awaits a call cancels it on the host, so `asyncio.timeout` and `TaskGroup` work as usual. `exec` also takes `timeout` in seconds.

## Differences from the other SDKs

Durations are seconds. If the program is killed, an embedded engine ends with it and so do its machines. Python does not support Windows hosts.

## Reference

The [Python API reference](/docs/nestlet/reference/python-api) lists the full API.

Guides with this language in a tab: [run a command](/docs/nestlet/guides/run-command), [web server](/docs/nestlet/web-server), [files](/docs/nestlet/guides/files), [integration tests](/docs/nestlet/guides/integration-tests). Also see [who destroys a machine](/docs/nestlet/concepts/ownership) and [errors](/docs/nestlet/reference/errors).
