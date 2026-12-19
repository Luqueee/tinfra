# @tinfra/workspaces

Run an HTTP service in the workspaces of a pluggable runtime, as a Tinfra resource. Install it next to `tinfra`:

```ts
import { tinfra } from 'tinfra';
import { nestlet, workspaces } from '@tinfra/workspaces';

const sandbox = workspaces(nestlet('/fixtures/input.json'));
export default tinfra.bind(
  'api',
  sandbox({ imageId: 'http', argv: ['/app'], guestTcpPort: 8080 }, { readyPath: '/health' }),
);
```

Tinfra opens one connection per session, shares it between that session's workspaces, publishes `url` only after `readyPath` answers 2xx, and releases everything when the session ends. Loading or planning a project starts nothing.

`nestlet(source)` is the bundled runtime. Each workspace is a Nestlet machine booted from a configured image, with NAT and a forwarded guest TCP port; the host needs the `nat` and `tcp_forward` capabilities, otherwise acquisition fails with `NestletCapabilityError`. It needs the optional peer `nestlet` 0.3.0, loaded when a workspace starts. `source` is the path of a JSON file with the host's `executable`, `assets`, `backend`, `images` and `system` (with `nat` enabled), read when the first workspace starts, or the client options themselves (`{ host }` to launch one, `{ socketPath }` for a running one).

`sshDocker(host, options?)` runs the service as a container on the Docker engine of a machine you reach over SSH, and forwards its port to a free local one through an SSH tunnel, so the URL is plain loopback and nothing is exposed on a network. It needs only the `ssh` command with key-based access that works without prompts, and `docker` for the user on the host. `host` is whatever `ssh` takes, so aliases, users and jump hosts from your SSH configuration apply:

```ts
const remote = workspaces(sshDocker('tinfra@lab'));
export default tinfra.bind(
  'api',
  remote(
    { image: 'ghcr.io/acme/api:1', port: 8080, env: { MODE: 'test' } },
    { readyPath: '/health' },
  ),
);
```

A workspace is `{ image, command?, port, env? }`. Environment values travel as arguments, so they are visible on the host and must not be secrets. Containers carry the label `tinfra.workspace=ssh-docker`; if Tinfra is killed, `docker ps -a --filter label=tinfra.workspace=ssh-docker` on the host finds any left behind.

`microsandbox(options?)` runs the service in a [Microsandbox](https://github.com/superradcompany/microsandbox) microVM on this machine, booted from an existing OCI image, with the guest port mapped to a free host loopback port. Install `microsandbox` 0.8.7 next to Tinfra (an optional peer, loaded only when a workspace starts); the host needs hardware virtualization (`/dev/kvm` on Linux). There is no fallback to Docker or a local process.

```ts
const local = workspaces(microsandbox());
export default tinfra.bind(
  'api',
  local(
    { image: 'ghcr.io/acme/api:1', port: 8080, env: { MODE: 'test' } },
    { readyPath: '/health' },
  ),
);
```

A workspace is `{ image, port, command?, env?, cpus?, memoryMiB? }`. Environment values are stored with the microVM and must not be secrets. Every microVM is named `tinfra-<uuid>`; if Tinfra is killed, `msb ls` (or `Sandbox.list()`) shows any left behind. `failed` rejects when the microVM or its service exits while the workspace is held.

To run elsewhere, implement `WorkspaceRuntime` (`connect()` returns a connection that acquires `WorkspaceInstance`s) and pass it to `workspaces()`. Check it with `runWorkspaceRuntimeConformance(runtime, { spec })`, which returns checks to register with your test framework. `ready()` returns `{ url }`: an `https:` origin for any host, or an `http:` origin for `127.0.0.1` or `[::1]`, with no path, query or credentials. `failed` is optional for runtimes that cannot report a later failure. A workspace gets no inputs from other resources, so a remote one cannot reach a database that Tinfra started locally.
