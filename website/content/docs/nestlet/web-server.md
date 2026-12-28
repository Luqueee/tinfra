---
title: Run a web server
seoTitle: Run a Web Server in a Disposable Linux VM | Nestlet
description: Start an HTTP server in a machine, wait until it answers and request it through a forwarded port.
group: Guides
order: 11
---

To serve HTTP from a machine, start it with NAT networking and a forwarded port, start the server with `spawn`, and poll the forwarded address on `127.0.0.1` until it answers. The port is open as soon as the machine starts, before your server listens.

[nestlet-demo:http-server]

## Requirements

- Linux x86-64 with `/dev/kvm`, or an [installed host](/docs/nestlet/installation) on macOS or Windows
- Node.js 24, Python 3.11 or Go 1.26, with the [SDK installed](/docs/nestlet/installation#install-the-sdk)
- On a Linux host you installed yourself, the `passt` package. The embedded engine includes it

## The program

```ts title="main.mts" tab="TypeScript" src="nestlet/http-server/main.mts"

```

```python title="main.py" tab="Python" src="nestlet/http-server/main.py"

```

```go title="main.go" tab="Go" src="nestlet/http-server/main.go"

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

```text title="Output" src="nestlet/http-server/output/main.mts.txt"

```

## What happened

`Network.nat()` gives the machine outbound networking, and `forward: 8000` asks for guest port 8000 on a free port of your computer's `127.0.0.1`. `machine.forward.port` holds that port. It exists only when you ask for a forward, and each run can get a different number.

`spawn` returns without waiting for the server to exit. The loop requests the page until it gets an answer or 30 seconds pass. Python's server must listen on all guest interfaces for the forward to reach it, which `http.server` does by default. A server that binds only to the guest's `127.0.0.1` cannot be reached.

The server process ends with its block, and the machine is destroyed after it.

## From the CLI

The CLI publishes no ports, so this version requests the server from inside the machine:

```sh title="main.sh" src="nestlet/http-server/main.sh"

```

## Failure cases

- `Connection reset by peer` or `Connection refused` for the first requests: the server is not listening yet. Poll, as above.
- The resets never stop: the server is bound to the guest's `127.0.0.1`, or it crashed. Read its stderr.
- `unsupported-capability` when starting: the host cannot provide NAT. Install `passt`, or remove `"nat": false` from the host's `host.json`.

## Network reach

The forwarded port listens on `127.0.0.1` only. The guest can open outbound connections, including to other computers on your local network, but not to services that listen only on your computer's `127.0.0.1`. Give a machine a network only when its code may reach that far. See [security](/docs/nestlet/security).

## Related

- [Networking](/docs/nestlet/guides/networking)
- [Run a command](/docs/nestlet/guides/run-command)
- [TypeScript processes](/docs/nestlet/typescript#processes-and-streaming)
