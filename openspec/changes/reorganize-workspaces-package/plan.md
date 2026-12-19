# Reorganize the workspaces package

## Scope and decisions

`@tinfra/workspaces` has grown by accretion. A reorganization with **no observable behavior change** (`skip_specs`): the public root exports stay identical, so `bun run check:api` must report no drift in `etc/index.api.md`. Applies "Generalize, do not specialize" and the module limits of `AGENTS.md`.

What is wrong today (observed in `packages/workspaces/src`):

| Problem                                                      | Evidence                                                                                                                                                                                                   |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared logic is copied per adapter                           | the free loopback port finder in `microsandbox/ports.ts` and `ssh-docker/ssh.ts`; `discard` (cleanup after a failed start keeping the primary error) in two adapters; `combine` in `runtime/workspaces.ts` |
| `runtime` mixes four responsibilities                        | port types (`model.ts`), session engine (`workspaces.ts`), readiness polling (`readiness.ts`, Effect) and the conformance suite (`conformance.ts`)                                                         |
| "runtime" names both the port module and each adapter's file | `nestlet/runtime.ts`, `microsandbox/runtime.ts`, `ssh-docker/runtime.ts`; helpers are `ports.ts`, `sdk.ts`, `ssh.ts`                                                                                       |
| A test-only adapter lives in an unrelated directory          | `test/runtime/docker.test.ts` exercises the conformance suite                                                                                                                                              |

Target map (module → responsibility → depends on):

```
core/port         types, endpoint validation, failure aggregation, loopback port  → (tinfra types)
core/session      workspaces() factory, pool, lease, readiness (effect)           → core/port
core/conformance  runWorkspaceRuntimeConformance                                  → core/port
adapters/{nestlet,ssh-docker,microsandbox}  spec, adapter, client, instance, index → core/port
```

`core/` is the workspace implementation and `adapters/` holds one directory per runtime, so the two are told apart by path; an adapter imports only `core/port`.

The maintainer approved the scope and the registry changes: `@tinfra/workspaces/runtime` is replaced by `core/port`, `core/session` (keeps `effectExecution`) and `core/conformance`, with the adapters under `adapters/`. Endpoint validation (`endpointOrigin`) moves to `port` because it defines the endpoint contract that both `session` and `conformance` use. The ssh-docker loopback finder now reports the shared finder's error when no port is allocated.

## Phase 1: Split `runtime` into `port`, `session` and `conformance`

**Contracts:** none public; root exports unchanged.

**Tests:** existing tests move to `test/core/port`, `test/core/session` and `test/core/conformance` (adapters under `test/adapters/`) (including the Docker adapter test); the shared failure and loopback helpers get a small test.

- [x] 1.1 Move the files with `git mv`, register the three modules, remove `src/runtime/`.
- [x] 1.2 Extract `discard`, `combineFailures` and `freeLoopbackPort` once into `port` and use them from the session and the adapters.
- [x] 1.3 Verify with `bun run check:architecture` and the workspaces tests.

## Phase 2: Give every adapter the same file roles

**Contracts:** none public.

- [x] 2.1 Split each of `nestlet`, `ssh-docker` and `microsandbox` into `spec.ts`, `adapter.ts`, `client.ts` and `instance.ts` plus the barrel; keep messages, timeouts and behavior.
- [x] 2.2 Update ADR 0015 for the new module names.
- [x] 2.3 Verify with `bun run build`, `bun run check:api` (no drift), `bun run check:specs` and `bun run verify:fast`.
