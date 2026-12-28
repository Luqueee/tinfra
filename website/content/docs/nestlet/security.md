---
title: Security
description: What isolates a Nestlet machine from your computer, what does not, and how to use it carefully.
group: Reference
order: 74
---

A Nestlet machine runs its own Linux kernel under hardware virtualization, so a command in the guest does not share your kernel. That is a boundary, not a guarantee. The project's own documentation says a machine is not a secure sandbox for untrusted code, so do not rely on it alone to contain code you believe is hostile.

## What the machine separates

- The guest has its own kernel, filesystem, processes and network stack.
- Commands run as root inside the guest by default. Guest root is not root on your computer.
- Image layers are unpacked inside a preparation guest, never on your computer.
- A machine starts with no network.

## What it does not promise

- A bug in QEMU, KVM, the host kernel, Apple's framework or Nestlet's host-side code could let guest code reach your computer.
- The embedded engine runs inside your program, with your user's permissions. A guest escape there reaches your user's files.
- Processes of the same user are not separated from one another: any of them can use your host socket.
- A system host runs QEMU as root. A guest escape in any user's machine reaches root, image names and disks are shared between users, and an image one user publishes can run in another user's machine.

## Network

With NAT the guest reaches the internet and your local network, including services on your computer's network address. It does not reach your computer's `127.0.0.1`. A forwarded port listens only on your `127.0.0.1`. Bridges put the guest on your LAN. Do not give untrusted code a network.

## Files, volumes and secrets

- A volume exposes a host directory to the guest, writable unless you say `ro`. Share the smallest directory, never your home directory.
- `upload`, `write` and `nestlet cp` put your data in the guest, where its code can read and send it.
- Snapshots and committed images keep what was on disk, including tokens. The store is not encrypted. Remove snapshots you no longer need.

## The host socket

The user socket is `0600` in a `0700` directory. The system socket is world-writable (`0666`), and the host checks the caller's user ID. Restrict a system host with a socket drop-in: `SocketMode=0660` and `SocketGroup=nestlet`. There is no authentication over TCP, so do not expose a host on a network.

## Resource limits

Each machine has a fixed CPU count and memory size, a 16 GiB sparse disk, command timeouts and output limits, and hosts cap the number of machines. There is no quota on the size of a shared volume, and no documented cap on the CPU or memory you can ask for.

## Recommendations

1. Use the user host or the embedded engine rather than a shared system host.
2. Give no network and no volume unless the task needs it.
3. Keep credentials out of machines that run code you do not trust, and destroy them after use.
4. Keep Nestlet, QEMU and your kernel up to date.
5. For hostile code, add your own layers: a dedicated computer or cloud VM.

The [repository](https://github.com/Luqueee/nestlet) has no security policy file yet, so do not post exploit details in a public issue.

## Related

- [Networking](/docs/nestlet/guides/networking)
- [Volumes](/docs/nestlet/guides/volumes)
- [Architecture](/docs/nestlet/concepts/architecture)
