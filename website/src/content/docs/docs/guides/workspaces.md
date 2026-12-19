---
title: Run a service in a workspace
description: Run HTTP services for Tinfra tests in Nestlet workspaces or on a remote Docker host over SSH, with readiness checks and cleanup.
---

Use `@tinfra/workspaces` when a test needs an HTTP service running in a Nestlet workspace or on a remote Docker host. Install it alongside `tinfra` and prepare the runtime before running the test. Project loading and planning start nothing; a session opens one runtime connection, shares it among that session's workspaces, and releases workspaces and the connection at the end. Tinfra waits for an HTTP 2xx response before publishing the resource's `url`; your test can then make its own assertions against the service.

## Nestlet

Install the optional peer `nestlet@0.3.0`. Each workspace runs as a Nestlet machine with NAT and a forwarded guest TCP port, so the host must serve machines (`system` configuration with `nat` enabled) and offer the `tcp_forward` capability; otherwise starting a workspace fails with `NestletCapabilityError`. The host file or options take `executable`, `assets`, `backend`, `images` and `system`. Prepare a compatible Nestlet host, kernel, initramfs, boot image, blank disk, writable cache directory and OCI image layout. The [complete Nestlet example](https://github.com/Luqueee/tinfra/tree/main/examples/oci-workspace-http) describes the matching fixture build and KVM prerequisites. KVM mode requires Linux x86-64, usable `/dev/kvm`, QEMU, `qemu-img` and `mkfs.ext4`.

Create a trusted JSON input with absolute paths:

```json
{
  "executable": "/fixtures/nestlet-host",
  "backend": { "kind": "qemu" },
  "assets": {
    "kernel": "/fixtures/bzImage",
    "initramfs": "/fixtures/initramfs.cpio.gz",
    "bootImage": "/fixtures/base.qcow2",
    "blankDisk": "/fixtures/blank.qcow2",
    "cacheDir": "/fixtures/cache"
  },
  "images": { "http": "/fixtures/oci/layout" },
  "system": {
    "store": "/fixtures/store",
    "firmware": { "code": "/fixtures/OVMF_CODE.fd", "varsTemplate": "/fixtures/OVMF_VARS.fd" },
    "nat": true
  }
}
```

```ts
// tinfra.config.ts
import { tinfra } from 'tinfra';
import { nestlet, workspaces } from '@tinfra/workspaces';

const sandbox = workspaces(nestlet('/fixtures/input.json'));
export default tinfra.bind(
  'api',
  sandbox(
    { imageId: 'http', argv: ['/workload', 'serve-http'], guestTcpPort: 8080 },
    { readyPath: '/health', timeoutMs: 30_000 },
  ),
);
```

`nestlet` also accepts client options: `{ host }` to launch a host or `{ socketPath }` for a running host. The path-based input is read when the first workspace starts. `readyPath` defaults to `/`, and `timeoutMs` defaults to 30 seconds for acquisition and application readiness. The image must contain the command and serve the specified guest port.

## SSH and Docker

Use key-based SSH access that works without prompts and ensure the remote user can run Docker and pull the image. SSH aliases, users and jump hosts in your SSH configuration work normally.

```ts
import { tinfra } from 'tinfra';
import { sshDocker, workspaces } from '@tinfra/workspaces';

const remote = workspaces(sshDocker('tinfra@lab'));
export default tinfra.bind(
  'api',
  remote(
    { image: 'ghcr.io/acme/api:1', port: 8080, env: { MODE: 'test' } },
    { readyPath: '/health' },
  ),
);
```

The workspace spec accepts `image`, `port`, optional `command` and `env`; `sshDocker(host, { ssh: '/path/to/ssh' })` selects another SSH executable. The remote container publishes to remote loopback and an SSH tunnel forwards it to a free local loopback port. Environment values travel as command arguments and are visible on the host: **do not put secrets in them**.

## Local microVMs

`microsandbox()` runs the service in a Microsandbox microVM on this machine. Install `microsandbox` 0.8.7 alongside `tinfra` and use a host with hardware virtualization (`/dev/kvm` on Linux); there is no fallback to Docker or a local process.

```ts
import { microsandbox, workspaces } from '@tinfra/workspaces';

const local = workspaces(microsandbox());
export default tinfra.bind(
  'api',
  local({ image: 'ghcr.io/acme/api:1', port: 8080 }, { readyPath: '/health' }),
);
```

The spec accepts `image`, `port`, optional `command`, `env`, `cpus` and `memoryMiB`. The guest port is mapped to a free host loopback port and the URL is `http://127.0.0.1:<port>`. Each microVM is named `tinfra-<uuid>`, so leftovers after a crash show in `msb ls`.

## Use and troubleshoot

```ts
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);
test('workspace is healthy', { needs: ['api'] }, async ({ api }) => {
  expect((await fetch(`${api.url}/health`)).ok).toBe(true);
});
```

Run the test with `tinfra test`. If it times out before receiving a URL, check the host prerequisites, image and command, guest/container port, and whether the health path returns 2xx; use `tinfra --verbose test` for startup and cleanup errors.

For Nestlet, use a short local `TMPDIR` if Unix socket paths exceed platform limits. If release cannot be confirmed, the client reports the workspace ID and control socket and retains the private host; inspect the workspaces before removing its directory or stopping the host. For SSH, verify noninteractive SSH and remote Docker access. After a crash, inspect remote leftovers with `docker ps -a --filter label=tinfra.workspace=ssh-docker` before removing any container.

A workspace receives no inputs from other Tinfra resources: a remote workspace cannot automatically reach a database started locally. Nestlet mode does not silently fall back to a local process. The example does not recover from a host crash or make untrusted workloads safe.

For another platform, implement `WorkspaceRuntime`: `connect()` returns a session connection, `acquire()` returns a workspace with `ready()` and `release()`, and `close()` closes the connection. `ready()` returns an origin without path, query or credentials: HTTPS for any host, or HTTP only for `127.0.0.1` or `[::1]`. An optional `failed` promise can report a later workspace failure. Check an implementation using `runWorkspaceRuntimeConformance(runtime, { spec })` and register its returned checks with your test framework.
