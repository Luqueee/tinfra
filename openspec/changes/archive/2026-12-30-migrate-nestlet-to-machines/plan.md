# Plan

## Scope and decisions

Move the Nestlet runtime of `@tinfra/workspaces` from the lease API of `@nestlet/client` 0.1.1, which no longer works against a current Nestlet host and is being removed from it, to the machine API of the `nestlet` package, pinned to 0.3.0 (the first release without the lease API; `nestlet@0.2.0` fails against a host without it). The owner approved this migration on 2026-12-18 and confirmed that Nestlet has no external users. `nestlet(source)` and the workspace spec (`imageId`, `argv`, `guestTcpPort`, `env`) keep their shape; `argv` may now be omitted to run the image's default command. Each workspace is a machine from the configured image with NAT and a forwarded guest TCP port, kept alive by the open client and destroyed on release. The host file now also needs `backend` and `system` (machines are served only with a `system` configuration). A host without `nat` or `tcp_forward` fails acquisition with `NestletCapabilityError`.

## Phase 1: The runtime

- [x] 1.1 Replace `@nestlet/client` with `nestlet` 0.3.0 (optional peer, dev dependency, lockfile, policy registry, distribution smoke) and rewrite the runtime over `client.machines` (`negotiate`, `createMachine`, `startWorkload`, `forward`, `destroy`).
- [x] 1.2 Update the package README, the workspaces guide, the OCI example, ADR 0015 and the API report.
- [x] 1.3 Verify against a real Nestlet host: on 2026-12-18 a host built from Nestlet main (after the workspace removal) with `nestlet@0.3.0` from npm started a workspace from a configured OCI image with NAT and a forwarded guest port, answered HTTP 200 through `ready()` and closed the port on `release()`, leaving no QEMU process.
