# 0017 — Docker workspaces on a host reached over SSH

Status: proposed; builds on ADR 0015 and ADR 0016.

## Context

ADR 0016 widened the workspace runtime port so a remote runtime could exist, and dropped E2B because it is a paid service. What remains useful and free is the case most teams already have: a machine they own, with Docker, reachable over SSH. Running the service under test there keeps the local machine free and is the first runtime that runs somewhere else.

## Decision

`sshDocker(host, options?)` is exported from `@tinfra/workspaces` as a module of its own, `@tinfra/workspaces/ssh-docker`. It implements `WorkspaceRuntime` with the spec `{ image, command?, port, env? }`.

- **Only `ssh`.** Every action is `ssh <host> <command>`, so the host is whatever `ssh` resolves: an alias, a user, a jump host, a key from the agent. Tinfra stores no credentials and adds no dependency. The user on the host must be able to run `docker`, and key-based access must work without a prompt (`BatchMode=yes`).
- **Container.** `docker create --name tinfra-<uuid> --rm --label tinfra.workspace=ssh-docker -p 127.0.0.1::<port>` followed by `docker start` publishes the port on the host's loopback only, and `docker port` reads the port Docker chose. The name is chosen before anything runs, so a start that fails or is cancelled can remove the container even when ssh never answered. A remote command can outlive the cancelled ssh, so creating and starting are separate: what a late `docker create` leaves behind never started.
- **Endpoint.** `ssh -N -L 127.0.0.1:<free local port>:127.0.0.1:<remote port>` forwards it, with `ExitOnForwardFailure=yes`. The endpoint is `http://127.0.0.1:<local port>`, which ADR 0016 accepts, so nothing is exposed on any network and the port stays unchanged.
- **Failure and release.** `failed` rejects when the tunnel process ends unexpectedly, the first runtime with a real source for it. Release closes the tunnel and runs `docker rm -f`. A failed start removes the container and reports both failures.
- **No secrets in errors.** An ssh failure reports ssh's stderr, never the command, whose arguments carry the environment. Environment values travel as arguments, so they are visible in the host's process list and are not suitable for secrets; the documentation says so.
- **Quoting.** Arguments are quoted for the POSIX shell ssh runs on the host. A host that is empty or starts with `-` is refused, so it cannot be read as an ssh option.

The port and the shared lifecycle did not change. This is the third implementation, after Nestlet and the Docker runtime used in the tests, and the conformance suite is the same.

## Alternatives considered

- **`docker -H ssh://host` or the Docker API over TCP.** Rejected: the published port would be on the host's network, so Tinfra would need plain HTTP to a remote address, which ADR 0016 refuses, or an `https` endpoint the host does not provide.
- **An SSH library.** Rejected: it adds a dependency and a second implementation of what the user's `ssh` configuration already does.
- **One shared SSH connection (`ControlMaster`).** Deferred: each workspace opens one tunnel and runs a few commands, so the extra handshakes are small.
- **A module named for the capability instead of `ssh-docker`.** The module follows the precedent of `nestlet`; the exported name says what it does.

## Out of scope

- Building images on the host, mounting files, or copying artifacts to it.
- Resources that Tinfra starts on this machine: the service in the container cannot reach them, as ADR 0016 notes.
- Reaping leftovers after a crash.

## Risks

- **Leftovers after a crash.** If Tinfra is killed, the tunnel process and the container stay. The container carries the label `tinfra.workspace=ssh-docker`, so `docker ps -a --filter label=tinfra.workspace=ssh-docker` finds them. A cancelled acquisition can also leave a stopped one if it is cancelled while `docker create` is still pulling the image.
- **Local port race.** The free local port is found by binding and releasing it, so another process can take it before `ssh` does. `ExitOnForwardFailure=yes` turns that into a tunnel failure, not a wrong endpoint.
- **Trust.** The runtime runs `docker` as the SSH user on that host. Use a host and user meant for it.
