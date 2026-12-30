# Unify library imports

One breaking change: expose all capabilities through named root exports, except the runner integrations. Keep explicit gRPC transport security; `grpc.client` replaces `grpcJs`. The existing runtime names take precedence. Project builders use `projectPlan`, `projectRef`, `ProjectContainerSpec`, `ProjectReady` and `ProjectRef`. Keep the Kit API unchanged.

## Phase 1 — Atomic public cutover

- [x] 1.1 Consolidate public entry points and defer optional transports.
- [x] 1.2 Migrate consumers, generation, examples, reports and documentation together.
- [x] 1.3 Check the API, cold imports, installed consumers, tests and site build.
