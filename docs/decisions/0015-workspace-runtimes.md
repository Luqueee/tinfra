# 0015 — `@tinfra/workspaces`: workspace runtimes

Status: proposed; records the design merged in PRs #142, #144 and #146, and is accepted when the maintainer approves this record.

## Context

A test sometimes has to run the service under test somewhere other than a local process or a container Tinfra starts itself: a microVM, a sandbox service, a managed runner. The first such environment is Nestlet, whose TypeScript client acquires a workspace from a host, forwards one guest TCP port to `127.0.0.1` and releases the workspace when done.

The existing ports do not fit. `ContainerRuntime` (ADR 0011) includes image builds, bind mounts and exec, which Nestlet's client does not offer. The `Provider` / `Lease` port (ADR 0010) fits: acquire something, wait until it is ready, release it. What was missing was the code that every such runtime would repeat: sharing one connection per session, waiting for the application rather than the VM, and releasing in order with every failure reported.

## Decision

`@tinfra/workspaces` is a package that turns any object implementing a small runtime port into a Tinfra resource that serves HTTP and exposes its `url`. The runtime is a value passed in, so a runtime written outside this repository needs no change in Tinfra. Nestlet is the first value; it is exported from the same package and is not special to the rest of it.

### The port

```ts
interface WorkspaceEndpoint {
  readonly host: '127.0.0.1';
  readonly port: number;
}

interface WorkspaceInstance {
  readonly failed: Promise<never>; // rejects if the workspace dies after it was acquired
  ready(options: { readonly signal: AbortSignal }): Promise<WorkspaceEndpoint>; // the endpoint, not the application
  release(): Promise<void>; // rejects if removal could not be confirmed
}

interface WorkspaceConnection<Spec> {
  acquire(spec: Spec, options: { readonly signal: AbortSignal }): Promise<WorkspaceInstance>;
  close(): Promise<void>;
}

interface WorkspaceRuntime<Spec> {
  readonly kind: string;
  connect(): Promise<WorkspaceConnection<Spec>>;
}
```

`Spec` is whatever the runtime needs to start one workspace; Tinfra passes it through untouched.

### The resource

```ts
const sandbox = workspaces(nestlet('/fixtures/input.json'));
export default tinfra.bind(
  'api',
  sandbox({ imageId: 'http', argv: ['/app'], guestTcpPort: 8080 }, { readyPath: '/health' }),
);
```

`workspaces(runtime)` returns a factory. Each call declares one owned resource whose single output is `url`. Public signatures are plain Promises; no Effect type is exported.

### Behavior

- Loading or planning a project starts nothing; the connection opens when the first workspace is acquired.
- One connection per session, shared by that session's workspaces and closed after the last release. Sessions never share a connection.
- `url` is published only after the endpoint answers 2xx on `readyPath` (default `/`), without following redirects. Each probe has a 3 second limit and probes repeat every 500 ms until `timeoutMs` (default 30 000).
- Only a loopback endpoint is accepted, with a port from 1 to 65535. Anything else fails the resource.
- If the workspace fails or the signal aborts while waiting, readiness rejects with that failure or reason and `url` stays empty.
- Acquisition, release and close are all attempted even when one fails. When two of them fail, the error is an `AggregateError` that carries both, with the original failure first.

### The Nestlet runtime

`nestlet(source)` takes the client options (`{ host }` to launch a host, `{ socketPath }` for a running one) or the path of a JSON file with the host's `executable`, `assets` and `images`. The file is read when the first workspace starts, not when the project loads. Tinfra checks only that the file looks like a host description; the client validates every asset and image path when the host starts.

`nestlet` is an optional peer, pinned to the exact version the adapter was tested with (0.2.0), and is imported when a workspace starts. Each workspace is a machine of its machine API (NAT plus a forwarded guest port), alive while the client is open; the earlier lease API of `@nestlet/client` 0.1.1 was replaced on 2026-12-18 with the owner's approval. Without it, acquisition fails with `Missing optional dependency "nestlet"`. It never falls back to a local process or Docker.

### Conformance

`runWorkspaceRuntimeConformance(runtime, { spec })` returns checks to register with any test framework. A runtime is accepted when it passes all four: it serves a loopback endpoint and confirms release; concurrent workspaces of one connection get distinct endpoints; a cancelled acquisition rejects; closing a connection twice does not fail. Nestlet passes them against a real QEMU/KVM host; a fake runtime exercises the suite itself in unit tests.

## Packaging

`@tinfra/workspaces` depends only on `tinfra`, for the `Provider`, `Lease`, `Resource` and `AcquireContext` types, and on `effect`. `tinfra` depends on neither it nor the Nestlet client. It is versioned with the other packages through the fixed Changesets group and staged with them in the external-case runner.

The architecture policy only lets the `cli` profile depend on the `facade` (`tinfra`). The `adapter` profile may depend on `foundation` and `contracts` only, and the port types live in `tinfra`, so the package is registered as `cli`, as `@tinfra/kit` is. The name misdescribes it; moving those types to something `adapter` may import would remove the mismatch and is a separate decision.

Inside, `core/` is the workspace implementation and `adapters/` holds one directory per runtime. In `core/`, `port` holds the types and the helpers every runtime shares, `session` is the registered module with execution permission for Effect, used only to poll readiness, and `conformance` holds the suite. `adapters/nestlet` may depend on `core/port` and nothing else.

## Alternatives considered

- **Implement `ContainerRuntime`.** Rejected: Nestlet has no image builds or bind mounts, and a stub that throws would hide the mismatch.
- **A `tinfra/workspaces` subpath.** It shipped first (#142). Moved at the maintainer's request (#144) so that `tinfra` carries neither the runtime nor an optional peer for it.
- **Effect scopes for connection sharing and release.** Rejected for those two parts: finalizers of `acquireRelease` cannot fail, while the contract needs the release and close failures reported together. Readiness polling does use Effect. This is a deliberate exception to the guideline of writing lifecycle code with Effect.
- **A Nestlet-named module in `tinfra`.** Rejected by the rule that a technology is a value implementing a port, not a module.

## Out of scope

- Non-HTTP services, and endpoints that are not loopback.
- Reusing a workspace across sessions, snapshots, or any state shared between workspaces.
- Selecting a runtime from the command line or from `tinfra.config.ts` without code.
- A second runtime. The port has one real implementation; see the risks.

## Risks

- **One real runtime.** The conformance suite passes on a fake and on Nestlet. Until a second technology uses the port unchanged, it is unproven. A change in the port would break external runtimes.
- **Exact pin on a 0.x client.** Any client release needs a new adapter version. The peer being optional means a missing or wrong client surfaces at the first workspace, not at install.
- **Loopback only.** A runtime that cannot forward a port to `127.0.0.1` cannot be used without widening `WorkspaceEndpoint`.
- **Profile mismatch.** `@tinfra/workspaces` is registered as `cli` only because of the dependency policy; any change to profiles or to where the port types live affects it.
- **Hand-written cleanup.** The release and close ordering is covered by unit tests with injected failures, but host crashes and a real uncertain release were not exercised.

## Amendment: endpoints and failure (ADR 0016)

ADR 0016 replaces two parts of this record. `WorkspaceEndpoint` is `{ url }`, an HTTPS origin for any host or a loopback HTTP origin, instead of a loopback `{ host, port }`; the behavior rule and the "Loopback only" risk above no longer apply as written. `WorkspaceInstance.failed` is optional.
