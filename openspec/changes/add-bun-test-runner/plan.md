# Run tests with Bun

Bun is a third implementation of the runner port, after Vitest and `node:test`: nothing in the core changes.

## Phase 1 — `tinfra/bun` and `--runner=bun`

- [x] `bunTest` adapter in `tinfra/bun`; `tinfra test --runner=bun` starts `bun test` with the outputs in `TINFRA_OUTPUTS`.
- [x] `inferNeeds` through a Bun preload plugin that serves the rewritten sources.
- [x] The reader of `TINFRA_OUTPUTS` is shared with the `node:test` adapter; `sweep` moves into `runtime/vitest.ts` to keep `runtime/` within the structure limits.
- [x] The architecture check treats `bun:` imports like `node:` ones (runtime built-ins).
- [ ] Public surface: `tinfra/bun`, `BunTestOptions`, the `bun` value of `--runner`. Needs maintainer approval for the API report.
