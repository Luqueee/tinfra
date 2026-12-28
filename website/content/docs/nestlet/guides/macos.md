---
title: Linux services on an Apple Silicon Mac
seoTitle: Run Linux Services From an Apple Silicon Mac | Nestlet
description: Run Linux commands and services from an Apple Silicon Mac through an installed Nestlet host, and its limits.
group: Guides
order: 19
---

To run Linux services from an Apple Silicon Mac, install the Nestlet host with `nestlet daemon install` and point the SDK at its socket. Machines are ARM64 Linux virtual machines booted with Apple's Virtualization.framework. There is no embedded engine on macOS.

This page is written from the source and the project's test record. None of its commands were run for this site. The project has tested one Mac, an M5 running macOS 27.2.1.

## Requirements

- Apple Silicon. Intel Macs are not supported
- Host 0.7.3 or later, SDK newer than 0.8.2
- Images with a `linux/arm64` build

## Set up

```sh title="Terminal"
curl -fsSL https://github.com/Luqueee/nestlet/releases/latest/download/install.sh | sh
nestlet daemon install
```

`daemon install` prints the socket, `~/.local/state/nestlet/run/host.sock` by default. Give it to the SDK:

```sh title="Terminal"
export NESTLET_SOCKET="$HOME/.local/state/nestlet/run/host.sock"
```

TypeScript and Python read `NESTLET_SOCKET`. In Go, call `nestlet.Dial(path)` instead of `nestlet.Start`, and start machines from the client's `Builder`. The CLI finds the host itself.

## Run a service

Start the server in the machine with NAT and a port forward, then poll the forwarded port, as in [Run a web server](/docs/nestlet/web-server). Its TypeScript and Python programs connect to the host once `NESTLET_SOCKET` is set. The Go program calls `nestlet.Start`, so change it to use a `Dial` client.

## What is missing on macOS

- Shared directories (volumes)
- Disk and memory snapshots
- Forks
- System disks, image builds and `commit`
- Host bridges
- `linux/amd64` images

Machines stop when you log out. The ones the host keeps can be restarted. Running a service that must stay up across logouts is not what this setup is for.

The host's log is `~/.local/state/nestlet/nestletd.log`, its settings `~/.config/nestlet/host.json` and its launch agent `~/Library/LaunchAgents/dev.nestlet.nestletd.plist`.

## Alternatives

[Lima](https://lima-vm.io/) runs a long-lived Linux VM on macOS with file sharing and port forwarding, which suits a persistent development environment better. See [Nestlet and Lima](/docs/nestlet/compare/qemu-firecracker-lima).

## Related

- [Installation](/docs/nestlet/installation#set-up-the-host-on-macos)
- [Compatibility](/docs/nestlet/compatibility)
- [Networking](/docs/nestlet/guides/networking)
