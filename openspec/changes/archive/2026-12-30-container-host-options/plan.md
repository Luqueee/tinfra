# Express host networking, mounts, capabilities and stop time in `container()`

The maintainer approved extending the public API of `container()`: a project (`labs`) shells out to `docker run` for a proxy on the host network with a read-only config file, a gateway with `--cap-drop=ALL --cap-add=…`, an anonymous volume and `--stop-timeout`, and a one-shot client. Doing it through `container()` gives those containers the session labels, removal on failure and no fixed name (the hand-written `--name` raced with the `--rm` of the previous session). `ContainerSpec` already had `binds` and `autoRemove`; `container()` did not expose them.

## Phase 1 — Spec and options

- [x] `ContainerSpec` gains `volumes`, `network`, `capAdd`, `capDrop` and `stopTimeout`; `binds` accepts a `:ro` suffix on the container path. `validateHostPorts` also rejects published ports on the host network.
- [x] Docker API, Docker CLI and Testcontainers engines map every option. Removal also deletes anonymous volumes (`v: true` / `rm -v`; Testcontainers already did). Testcontainers has no setters for volumes and stop timeout: they go in the create request through the existing loopback subclass.
- [x] `ContainerOptions` gains `network`, `binds`, `volumes`, `capAdd`, `capDrop`, `stopTimeout`; `container()` validates them (`runtime/providers/container-host-options.ts`), the provider resolves relative bind sources and checks they exist, and on the host network passes no ports and reports `port` as the listening port.

## Phase 2 — Proof and docs

- [x] Unit tests: option validation, provider mapping, each engine's request (API, CLI, Testcontainers) and rejection of ports on the host network.
- [x] Integration test against Docker (API and CLI engines) with no fixed port: `docker inspect` of capabilities, stop timeout, mounts and network; read-only bind; anonymous volume gone after the session; a host-network `httpd` on a free high port reached through the `address` output.
- [x] Distribution consumer covers the new fields (type) and the validation (runtime); the API report is regenerated; the resources guide documents the options.

## Decisions

- `network` accepts only `host`: other values are about topology between containers (named networks), which `container()` does not model.
- Capability names are upper case without `CAP_`, never flags; Docker prints the CLI engine's `CapAdd` with the prefix and the API engine's as given, which is not observable through Tinfra.
- A relative bind source is resolved against the working directory (a bare name would be a named volume for `docker run -v`). A missing source fails before the container exists: Docker would create a root-owned directory.
- `port` on the host network is not published, so it is never random: it is the port the container listens on, used by outputs and probes.

## Open questions

- One-shot containers (a `postgres` client that runs a script and exits) are **out of scope here**. `container()` is a resource that is ready, has outputs and is held until the session ends; a container that exits has no address and the readiness probes (`tcp`, `http`, `exec`) cannot observe an exit (`exec` runs in a running container). Supporting it needs a new readiness (`{ type: 'exit' }` with the exit code) and `RunningContainer.wait()` in the port and in every engine, plus a decision on whether a non-zero exit fails the resource and on when to remove the container; that is a port change, not an option. Until then keep it as a `job()`; with `container()` managing the proxy and the gateway, only the one-shot client keeps a `--rm` name, and a unique `--name` removes the race.
- The container conformance suite does not exercise the new fields: a third-party runtime that ignores them would start the container without them. Extending it needs a new file in `runtime/containers` (at the 8-file limit) and `exec`-observable checks for every field; propose together with the one-shot work if wanted.
- Only the Docker engines were run against a real daemon; Testcontainers is covered by mapping tests.
