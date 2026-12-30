# Plan

## Scope and decisions

Add a local microVM runtime to `@tinfra/workspaces`: `microsandbox(options?)` implements the existing `WorkspaceRuntime` port, next to `nestlet` and `sshDocker`, as the module `@tinfra/workspaces/microsandbox`. The port, the shared lifecycle and the conformance suite do not change; the runtime is accepted when it passes that suite against real microVMs. Approved by the maintainer: the runtime as the first step of bringing the sandbox work into Tinfra, structured as one more adapter so other runtimes (Nestlet and later ones) plug in the same way.

- **Spec:** `{ image, port, command?, env?, cpus?, memoryMiB? }`. The image is an existing OCI reference; building images is out of scope.
- **Endpoint:** the guest `port` is mapped at creation to a free host loopback port, found by binding and releasing it; a collision fails creation rather than reporting a wrong endpoint. The endpoint is `http://127.0.0.1:<port>`.
- **Dependency:** `microsandbox` is an exact-pinned optional peer, loaded on the first acquisition, like `nestlet`. The version is the current release unless it fails the conformance suite, in which case 0.8.4 (used by the earlier sandbox prototype) is the fallback; the plan records which. Chosen: 0.8.7, which passes the conformance suite against real microVMs, so no fallback.
- **Failure and release:** `failed` rejects when the microVM exits while held. Release stops and removes the microVM and confirms it. A failed or cancelled start removes what it created and reports every failure.
- **Reused work:** the port mapping, creation cleanup and cancellation handling of the `feat/sandbox-environments` prototype, without its image workflows, private image store or Rust helper.
- **ADR 0021** records the runtime, as ADR 0017 did for `sshDocker`.

**Exceptions approved by the maintainer:** the real-microVM test skips as one block where `/dev/kvm` is missing (POLICY-002 record in `tooling/policies/exceptions.json`), and the adapter is written with plain promises like `nestlet` and `sshDocker`, as ADR 0021 explains.

Out of scope, as separate later changes: image workflows (Dockerfile and fluent builds, image cache), several services or `exec` in one sandbox, and crash recovery with a native helper.

## Phase 1: The runtime

**Contracts:** `microsandbox(options?)`, `MicrosandboxOptions` and `MicrosandboxWorkspace` exported from `@tinfra/workspaces`; module `@tinfra/workspaces/microsandbox` registered; optional peer `microsandbox`. API report updated for review.

**Tests:** hermetic tests with a stand-in SDK (port mapping, cancellation, cleanup failures, missing SDK, exit while held) that also run the conformance suite; a real-microVM test that runs the conformance suite and HTTP traffic on a host with `/dev/kvm`, skipped elsewhere; `verify:fast`, `check:api`, `test:distribution`.

- [x] 1.1 Implement `microsandbox()` under `packages/workspaces/src/adapters/microsandbox/` with the same file roles as `nestlet/` and `ssh-docker/`, register the module and the optional peer.
- [x] 1.2 Hermetic tests and conformance; API report, package README and ADR 0021.
- [x] 1.3 Verify against real microVMs on this machine: conformance suite and HTTP traffic, with no microVM left behind.
