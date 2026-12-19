# 0021 — Microsandbox microVM workspaces

Status: proposed; builds on ADR 0015, ADR 0016 and ADR 0017.

## Context

The workspace runtime port has runtimes for Nestlet and for Docker on a host reached over SSH, but none that starts an isolated environment on the developer's own machine from an ordinary OCI image. Microsandbox boots microVMs locally through an npm SDK, needs no daemon, and fits the port as one more adapter. An earlier sandbox prototype used it; this change brings over its port mapping and creation cleanup, without its image workflows, private image store or native helper.

## Decision

`microsandbox(options?)` is exported from `@tinfra/workspaces` as a module of its own, `@tinfra/workspaces/microsandbox`. It implements `WorkspaceRuntime` with the spec `{ image, port, command?, env?, cpus?, memoryMiB? }`; the port, the shared lifecycle and the conformance suite did not change.

- **SDK.** `microsandbox` is an exact-pinned optional peer (0.8.7, Apache-2.0), loaded on the first acquisition like `nestlet`; a missing package fails acquisition naming it. A host without virtualization fails with the SDK's own reason. There is no fallback to Docker or a local process.
- **Endpoint.** The guest `port` is mapped at creation to a free host loopback port, found by binding and releasing it; the endpoint is `http://127.0.0.1:<port>`. A collision fails creation instead of reporting a wrong endpoint.
- **Service.** The microVM boots the image, then its default command (or `command`, which replaces it) runs as the service.
- **Failure and release.** `failed` rejects when the microVM stops or the service exits while the workspace is held. Release force-destroys the microVM and confirms it is gone. A failed or cancelled start cancels the creation, removes what exists and, if removal cannot be confirmed, reports both failures naming the microVM.
- **Names.** Every microVM is named `tinfra-<uuid>`, so leftovers can be found with `msb ls`.
- **Plain promises.** Like `nestlet` and `ssh-docker`, the adapter is a thin mapping written with promises: the instance outlives the acquiring call, so a scope-based Effect lifecycle would only wrap the same calls. This is a deliberate exception to the Effect guideline.

## Alternatives considered

- **Reusing the prototype's Effect-based creation.** Rejected for this adapter: its state machine existed to support a private helper and image store, which are out of scope.
- **A bundled SDK.** Rejected: it ships a native binary per platform; an optional peer keeps installs that do not use it unchanged.

## Out of scope

- Building images (Dockerfile or fluent builds) and an image cache.
- Several services, or `exec`, in one sandbox.
- Reaping leftovers after a crash, which needs a native helper.

## Risks

- **Leftovers after a crash.** A killed Tinfra leaves the microVM running; its `tinfra-` name finds it.
- **Local port race.** Another process can take the free port before the microVM binds it; creation then fails.
- **Host requirements.** Hardware virtualization and the platform's native SDK package must be available.
- **Secrets.** Environment values are stored with the microVM.
