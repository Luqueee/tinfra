---
title: Your first machine
description: Open a shell in a new Alpine machine with the CLI, then exit and confirm the machine is gone.
group: Get started
order: 3
---

One command boots a Linux machine from the Alpine image, gives you a shell in it and deletes it when you leave.

## Before you start

- The CLI installed and a host set up ([Installation](/docs/nestlet/installation))
- Internet access the first time you use an image

## Open a shell in Alpine

`-it` connects your terminal to the machine. The first run pulls Alpine from Docker Hub; later runs start from the local copy.

```sh title="Terminal"
nestlet run --rm -it alpine /bin/sh
```

`--rm` deletes the machine when the command ends. Without it the machine keeps running until you delete it with `nestlet rm -f`. The machine has no network access unless you add `--network`, which on Linux needs the `passt` package.

## Check the guest kernel

At the Alpine prompt, print the kernel name, then leave the shell. Every file you changed goes with the machine.

```console title="Alpine guest"
/ # uname -s
Linux
/ # exit
```

## Confirm the machine is gone

```console title="Terminal"
$ nestlet ps
NAME   STATUS   IMAGE   UPTIME   RESOURCES
```

Only the header line is left.

> No host answers? If the CLI prints `no host answers at /run/user/1000/nestlet/host.sock`, the host service is not installed or not running. [Run setup again](/docs/nestlet/installation#set-up-the-host-on-linux).

## Next steps

- [Run a command](/docs/nestlet/guides/run-command) from a program.
- [What survives a machine](/docs/nestlet/concepts/storage).
- [CLI reference](/docs/nestlet/reference/cli).
