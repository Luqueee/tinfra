---
title: Networking
seoTitle: Network Access and Port Forwarding in Nestlet VMs
description: Give a machine NAT access, forward one port to your computer, and see what a machine can reach.
group: Guides
order: 13
---

A Nestlet machine starts with no network. Ask for NAT to give it outbound internet access, and add a port forward to reach a server inside it from your computer.

## The program

This example probes an HTTPS address from a machine without a network and from one with NAT.

```ts title="main.mts" tab="TypeScript" src="nestlet/network-access/main.mts"

```

```python title="main.py" tab="Python" src="nestlet/network-access/main.py"

```

```go title="main.go" tab="Go" src="nestlet/network-access/main.go"

```

```sh title="main.sh" tab="CLI" src="nestlet/network-access/main.sh"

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

```text title="Output" src="nestlet/network-access/output/main.mts.txt"

```

## Turn on NAT

- TypeScript: `Machine.start({ image }, { network: Network.nat() })`
- Python: `Machine.start(image=..., network=Network.nat())`
- Go: `builder.Network(nestlet.NAT())`
- CLI: `nestlet run --network IMAGE`, with `--network` before the image

On Linux, NAT runs through [passt](https://passt.top/), one process per machine. The embedded engine includes it; a host you installed needs your distribution's `passt` package. On macOS and Windows the installed files include a program for this, `nestlet-net`.

Inside the guest, DNS comes from `10.0.2.3`. Without NAT, a name lookup fails.

## Forward a port

`forward` publishes one guest port on a free port of `127.0.0.1`. It needs NAT, and it tells you nothing about whether your server is ready. [Run a web server](/docs/nestlet/web-server) shows the readiness loop. The CLI has no port option.

## What a machine can reach

With NAT, the guest reaches the internet and your local network, including your computer's own address on that network. It cannot reach services that listen only on your computer's `127.0.0.1`. Give a network only to code that may reach that far.

To forbid NAT on an installed host, set `"nat": false` in [host.json](/docs/nestlet/reference/configuration). Host bridges, which put a machine on your LAN, need a Linux host with `bridges` configured.

A machine with NAT or a bridge cannot take a memory snapshot, and a fork gets no network unless you ask for one.

## Related

- [Run a web server](/docs/nestlet/web-server)
- [Fork a machine](/docs/nestlet/guides/fork)
- [Security](/docs/nestlet/security)
