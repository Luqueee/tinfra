# Conformance for the host options of `container()` and Testcontainers against real Docker

#196 added `network`, `binds`, `volumes`, `capAdd`, `capDrop` and `stopTimeout` to `ContainerSpec`, but the conformance suite did not exercise them and the Testcontainers engine had only been tested with mocks. No public symbol changes: two checks are appended to the list `runContainerConformance` returns, and its description says what they cover.

## Phase 1 — Conformance checks

- [x] `binds, anonymous volumes and capabilities`: a read-only bind shows the host file and rejects writes; an anonymous volume is a mount; with `capDrop: ['ALL']` and `capAdd: ['NET_BIND_SERVICE']` the effective capabilities of the container are exactly that one (`CapEff` 0x400). Everything is read through `exec`.
- [x] `host network`: a runtime must refuse `ports` with `network: 'host'` before creating anything (nothing labelled is left), and a `httpd` in a container on the host network must answer on a free high port of the host chosen by the check, with no published ports.
- [x] The checks live in `conformance-checks.ts` (renamed from `conformance-failures.ts`: it no longer holds only failure checks). `runtime/containers` stays at 8 files.
- [x] Unit tests: the fake runtime of `conformance.test.ts` honours the fields and, for each one, a variant that ignores it is caught by the matching check.

## Phase 2 — Real Docker

- [x] `docker/options.test.ts` runs the existing host-option scenarios and the whole conformance suite on the Docker API, Docker CLI and Testcontainers engines, with no fixed port.
- [x] Docker API and Testcontainers leaked one stopped container per failed build (classic builder). Fixed with `forcerm: true` in `buildWithClient`; the CLI engine's BuildKit never left one.

## Decisions

- Conformance observes through the port only (`exec` and `host`), never through `docker inspect`, so it applies to any runtime. The platform-level facts (`HostConfig`, volume removal, `StopTimeout`) stay in the integration test.
- The capability check relies on `/proc/self/status` of the exec'd process, which on Docker carries the capabilities of the container. A runtime whose `exec` does not inherit them cannot pass; no engine of Tinfra does that.

## Open questions

- `stopTimeout` has no observable effect through `ContainerRuntime`: `remove` kills immediately (`force: true` / `rm -f`), and `RunningContainer` has no `stop`. It is verified only by `docker inspect` in the integration test. Observing it in conformance needs a graceful `stop` in the port; propose it with the one-shot container work (#196 open question), not here.
- Removal of the anonymous volume is verified by the integration test (`docker volume inspect`), not by conformance, since the port cannot list volumes.
- The failed-build conformance check does not assert that no container is left (the builder's containers carry no Tinfra label, so the port cannot find them); the regression is pinned by the unit test of the build options and was verified against a real daemon.
