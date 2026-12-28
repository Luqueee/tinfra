---
title: From images to machines
description: Why a machine can boot from an ordinary OCI image that has no kernel or init system.
group: Concepts
order: 61
---

Nestlet uses an OCI image as a source of files and settings, not as a machine to boot. The kernel and the first process are Nestlet's, so an ordinary `alpine` or `node` image works without a kernel, bootloader or init system.

## What happens to an image

1. The runtime resolves the name in its catalog, pulling it if it is missing.
2. It copies the image's OCI layout into a private input disk.
3. A preparation machine, a separate guest, verifies the layers and applies them onto a new disk. The image's layers are never unpacked on your computer, and its `ENTRYPOINT` and `CMD` do not run.
4. The runtime caches the prepared disk. Each machine writes to its own overlay over it.

So the first machine from an image takes longer, and later ones reuse the prepared disk. Destroying a machine deletes its overlay, not the image.

## What the image contributes

The files, the default environment, user and working directory, and the default command. `spawn` with the image default runs that command; starting a machine does not.

## Limits

- The image must have a build for the guest architecture.
- Writes share the machine's 16 GiB sparse disk with the image.
- Anything that needs an init system, such as systemd services, does not start by itself. Start processes with `spawn`.
- Machines from images cannot take memory snapshots. Those need a system disk, a full bootable disk with the Nestlet agent.

## Related

- [OCI images guide](/docs/nestlet/guides/images)
- [Storage](/docs/nestlet/concepts/storage)
- [Architecture](/docs/nestlet/concepts/architecture)
