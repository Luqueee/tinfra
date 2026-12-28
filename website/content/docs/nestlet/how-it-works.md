---
title: How Nestlet works
description: Follow one command into a machine and back, and see what is left when it ends.
group: Concepts
order: 60
---

Nestlet boots a virtual machine for your command, runs the command through a small agent inside the guest, and deletes the machine and its writes when you destroy it. The image stays cached for the next one.

## Who runs the command?

With the SDK on Linux, the engine runs as part of your program: it prepares the disk, starts QEMU with KVM and talks to the guest agent. With an installed host, the SDK or CLI sends the request over a Unix socket (a named pipe on Windows) to `nestletd`, which does the same work. On a Mac, `nestletd` boots machines with Apple's Virtualization.framework instead of QEMU.

The CLI never starts a host by itself. With `nestlet daemon install --user`, systemd starts the host on the first connection.

> Booted is not ready: a machine can run commands before a server inside it accepts connections. [Run a web server](/docs/nestlet/web-server) shows how to wait.

## Where the files go

The runtime keeps images in a local catalog and pulls from Docker Hub the first time you name one. Each machine boots from a disk made from that image, and everything it writes goes to its own overlay. Two machines from the same image never see each other's changes.

## Try it: leave a file behind

The first command writes a file in one machine and reads it back. The second starts a new machine from the same image and looks for that file.

```console title="Terminal"
$ nestlet run --rm alpine /bin/sh -c 'echo hello > /tmp/nestlet-note && cat /tmp/nestlet-note'
hello
$ nestlet run --rm alpine /bin/sh -c 'test ! -e /tmp/nestlet-note && echo clean'
clean
```

The second machine prints `clean`: the file went away with the first machine's overlay.

Without `--rm`, `nestlet run` leaves the machine running when the command ends. `nestlet ps` lists it and `nestlet rm -f` deletes it. In the SDK, `stop()` powers a machine off and keeps its disk; `destroy()`, or the end of an `await using` block, deletes it.

## Related

- [Architecture](/docs/nestlet/concepts/architecture)
- [OCI images](/docs/nestlet/concepts/images)
- [Storage](/docs/nestlet/concepts/storage)
- [Who destroys a machine](/docs/nestlet/concepts/ownership)
