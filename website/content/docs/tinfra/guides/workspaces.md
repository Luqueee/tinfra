---
title: Run in a workspace
seoTitle: 'Run test services in microVMs or over SSH | Tinfra'
description: Run HTTP services for tests in Nestlet machines, Microsandbox microVMs or a remote Docker host over SSH.
group: Guides
order: 100
---

`@tinfra/workspaces` runs the HTTP service under test somewhere other than your process tree: in a virtual machine, or in a container on a remote host. You provide the host and the image; Tinfra creates a workspace on it for the session and releases it afterwards. Pick one runtime:

| Runtime                           | Runs the service in                 | Needs                              |
| --------------------------------- | ----------------------------------- | ---------------------------------- |
| [`nestlet`](#nestlet)             | A Nestlet machine                   | A prepared Nestlet host and images |
| [`sshDocker`](#ssh-and-docker)    | A container on a remote Docker host | Key-based SSH access               |
| [`microsandbox`](#local-microvms) | A microVM on this machine           | Hardware virtualization            |

```sh title="Terminal"
npm install -D tinfra @tinfra/cli @tinfra/workspaces vitest@5
```

Loading the project starts nothing. A session opens one runtime connection, shares it between its workspaces and closes it at the end. Tinfra publishes a workspace's `url` only after it receives an HTTP 2xx response.

The examples below use placeholder images, hosts and paths, not public ones. Replace them with your own. The test expects the [example workload](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/oci-workspace-http), which returns the JSON string `"hello from Tinfra"` at `/health`.

## Nestlet

Install the optional peer `nestlet@0.3.0`. Each workspace runs as a Nestlet machine with NAT and a forwarded guest TCP port, so the host must serve machines (`system` configuration with `nat` enabled) and offer the `tcp_forward` capability; otherwise starting a workspace fails with `NestletCapabilityError`. The host file or options take `executable`, `assets`, `backend`, `images` and `system`. Preparing these is your job: a compatible Nestlet host, kernel, initramfs, boot image, blank disk, writable cache directory and OCI image layout. The [complete Nestlet example](https://github.com/tinfra-dev/tinfra/tree/v{{tinfraVersion}}/examples/oci-workspace-http) describes the matching fixture build and KVM prerequisites. KVM mode requires Linux x86-64, usable `/dev/kvm`, QEMU, `qemu-img` and `mkfs.ext4`.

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

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { nestlet, workspaces } from '@tinfra/workspaces';

const sandbox = workspaces(nestlet('/fixtures/input.json'));
export default tinfra.bind(
  'api',
  sandbox(
    {
      imageId: 'http',
      argv: ['/workload', 'serve-http'],
      guestTcpPort: 8080,
      env: { EXTRA: JSON.stringify('hello from Tinfra') },
    },
    { readyPath: '/health', startupTimeoutMs: 30_000 },
  ),
);
```

`nestlet` also accepts client options: `{ host }` to launch a host or `{ socketPath }` to use a host that is already running. A path-based input is read only when the first workspace starts. `readyPath` defaults to `/`, and `timeoutMs` defaults to 30 seconds for acquisition and application readiness. The image must contain the command and serve the specified guest port.

## SSH and Docker

Here the service runs in a container on a machine you already manage. Use key-based SSH access that works without prompts, and make sure the remote user can run Docker and pull the image. SSH aliases, users and jump hosts in your SSH configuration work normally.

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { sshDocker, workspaces } from '@tinfra/workspaces';

const remote = workspaces(sshDocker('tinfra@lab'));
export default tinfra.bind(
  'api',
  remote(
    {
      image: 'ghcr.io/acme/api:1',
      port: 8080,
      env: { EXTRA: JSON.stringify('hello from Tinfra') },
    },
    { readyPath: '/health' },
  ),
);
```

The workspace spec accepts `image`, `port`, optional `command` and `env`; `sshDocker(host, { ssh: '/path/to/ssh' })` selects another SSH executable. The remote container publishes to remote loopback and an SSH tunnel forwards it to a free local loopback port. Environment values travel as command arguments and are visible on the host: **do not put secrets in them**.

## Local microVMs

`microsandbox()` runs the service in a Microsandbox microVM on this machine, so you get VM isolation without a remote host. Install `microsandbox` 0.8.7 alongside `tinfra` and use a host with hardware virtualization (`/dev/kvm` on Linux); there is no fallback to Docker or a local process.

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { microsandbox, workspaces } from '@tinfra/workspaces';

const local = workspaces(microsandbox());
export default tinfra.bind(
  'api',
  local(
    {
      image: 'ghcr.io/acme/api:1',
      port: 8080,
      env: { EXTRA: JSON.stringify('hello from Tinfra') },
    },
    { readyPath: '/health' },
  ),
);
```

The spec accepts `image`, `port`, optional `command`, `env`, `cpus` and `memoryMiB`. The guest port is mapped to a free host loopback port and the URL is `http://127.0.0.1:<port>`. Each microVM is named `tinfra-<uuid>`, so leftovers after a crash show in `msb ls`.

## Test the service

The runtime is a configuration choice; the test is the same for all three:

```ts title="api.test.ts"
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);
test('returns the configured greeting', async ({ api }) => {
  const response = await fetch(`${api.url}/health`);
  expect(await response.json()).toBe('hello from Tinfra');
});
```

```sh title="Terminal"
npx tinfra test
```

The assertion shows that a request to the published `url` reached the example workload and returned the greeting set in `env`. It does not test how the runtime isolates the workload.

If the run times out before receiving a URL, check the host prerequisites, image and command, guest port and health path. Use `tinfra --verbose test` for startup and cleanup errors.

Readiness proves only that `/health` answers with a 2xx status. To check the shape of what the service returns, bind a typed client to its `url`. This version of the [SSH and Docker](#ssh-and-docker) project needs `zod` (`npm install -D zod`); the other runtimes take the same option:

```ts title="tinfra.config.ts"
import { tinfra } from 'tinfra';
import { http } from 'tinfra/protocols';
import { sshDocker, workspaces } from '@tinfra/workspaces';
import { z } from 'zod';

const remote = workspaces(sshDocker('tinfra@lab'));
const contract = http.define({
  health: { method: 'GET', path: '/health', responses: { 200: z.string() } },
});

export default tinfra.bind(
  'api',
  remote(
    {
      image: 'ghcr.io/acme/api:1',
      port: 8080,
      env: { EXTRA: JSON.stringify('hello from Tinfra') },
    },
    { readyPath: '/health' },
  ),
  { client: http.bind(contract) },
);
```

In the test, `await api.client.health.call()` returns the response body, typed and validated against the schema. The service must send it as `application/json`. Assert on that value to check its content. See [HTTP contracts](/guides/http-contracts).

For Nestlet, use a short local `TMPDIR` if Unix socket paths exceed platform limits. If release cannot be confirmed, the client reports the workspace ID and control socket and retains the private host; inspect the workspaces before you remove its directory or stop the host.

For SSH, verify that noninteractive SSH and remote Docker access work. After a crash, look for remote leftovers with `docker ps -a --filter label=tinfra.workspace=ssh-docker`, and inspect them before removing any container.

A workspace receives no inputs from other Tinfra resources: a remote workspace cannot automatically reach a database started locally. Nestlet mode does not silently fall back to a local process. The example does not recover from a host crash, and running untrusted workloads this way does not make them safe.

## Add another runtime

To run workspaces somewhere else, implement `WorkspaceRuntime`: `connect()` returns a session connection, `acquire()` returns a workspace with `ready()` and `release()`, and `close()` closes the connection. `ready()` returns an origin without path, query or credentials: HTTPS for any host, or HTTP only for `127.0.0.1` or `[::1]`. An optional `failed` promise can report a later workspace failure. Check an implementation using `runWorkspaceRuntimeConformance(runtime, { spec })` and register its returned checks with your test framework.
