---
title: OCI images
seoTitle: Run OCI Images as Disposable Linux VMs | Nestlet
description: Where machine images come from, how to load your own, and how to run an image command.
group: Guides
order: 15
---

A machine's filesystem comes from an OCI image. Name one and the runtime pulls it from Docker Hub, or load an archive you built yourself. The image only supplies files and settings: the kernel is Nestlet's, and the image needs no init system.

## Pick an image

Short names such as `alpine`, `python:3.12-alpine` or `ubuntu:24.04` resolve on Docker Hub, anonymously. The image must have a build for your host's architecture: `linux/amd64`, or `linux/arm64` on a Mac. An installed host can use other registries through the `registries` setting in [host.json](/docs/nestlet/reference/configuration). A host pulls two images at a time, so pull before you start many machines in parallel.

The runtime keeps a catalog of images and caches the disk it builds from each. Deleting a machine does not delete images. The embedded engine keeps images in its data directory and removes the least recently used pulled ones above 20 GiB.

## Run the image's own command

Starting a machine does not run the image's `ENTRYPOINT` or `CMD`. `spawn` with the image default does. The CLI is different: `nestlet run IMAGE` with no command runs the image's own command.

```ts title="main.mts" tab="TypeScript" src="nestlet/image-command/main.mts"

```

```python title="main.py" tab="Python" src="nestlet/image-command/main.py"

```

```go title="main.go" tab="Go" src="nestlet/image-command/main.go"

```

```sh title="main.sh" tab="CLI" src="nestlet/image-command/main.sh"

```

```text title="Output" src="nestlet/image-command/output/main.mts.txt"

```

## Load your own image

Load an OCI layout tar. Docker can write one with `docker buildx build --output type=oci,dest=app.tar .` (see Docker's [OCI exporter](https://docs.docker.com/build/exporters/oci-docker/)):

```ts title="load.mts"
import { Image, Machine } from 'nestlet';

const image = await Image.load('/path/to/app.tar', { tag: 'app:1' });
await using machine = await Machine.start(image);
```

Python uses `client.images.load`, Go uses `client.LoadImage`. The host verifies the archive and adds nothing when verification fails.

## Build images

Building and `commit` need an installed Linux host with a build disk configured. The embedded engine refuses both with `unsupported-capability`. See the [Python](/docs/nestlet/python) and [Go](/docs/nestlet/go) API references for the build calls.

## Failure cases

- `machine failed to start` with `debian` or `ubuntu`: hosts 0.6.3 and older only boot Alpine-based images. Update the host.
- `the image does not exist or this host has no access to it`: check the name and tag. Private registries need host configuration.

## Related

- [How images become machines](/docs/nestlet/concepts/images)
- [Parallel machines](/docs/nestlet/guides/parallel-machines)
- [Run a command](/docs/nestlet/guides/run-command)
