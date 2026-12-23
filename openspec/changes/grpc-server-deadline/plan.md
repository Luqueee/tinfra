# Plan

## Scope and decisions

Expose the real gRPC deadline in the server handler context for the existing `grpc-client` capability, preserving protocol fidelity under ADR 0005. The user approved the public API change: `CallContext.deadline` is a number of Unix epoch milliseconds, or `Infinity` when there is no deadline. Read the value from the transport, not from metadata or a reconstructed timeout. Do not publish packages.

## Phase 1: Expose the transport deadline

**Contracts:** Add `readonly deadline: number` to the exported `CallContext`; no wire contract changes.

**Tests:** Exercise real unary calls with and without a deadline and a streaming call with a finite deadline. Retain the existing metadata and cancellation checks.

- [x] 1.1 Add the deadline to the common server call context using the transport's `getDeadline()` for every method kind.
- [x] 1.2 Add focused real-client/server tests for finite and absent deadlines, including streaming, and verify metadata and cancellation remain intact.
- [x] 1.3 Run the focused tests and applicable project checks, recording results without publishing. `bun run verify:fast` passed with Bun 1.5.0 (1,448 tests passed, one skipped).

## Phase 2: Preserve TypeScript compatibility

**Contracts:** Change the exported property to `readonly deadline?: number` so consumers can construct a `CallContext` without it. The server still always supplies the actual transport deadline as Unix epoch milliseconds, or `Infinity` when there is no deadline.

**Tests:** Add a type test for a consumer-created context without `deadline`. Preserve the existing runtime checks for finite unary and streaming deadlines, absent deadlines, metadata and cancellation.

- [x] 2.1 Make `CallContext.deadline` optional in TypeScript without changing how the server obtains and supplies the transport deadline.
- [x] 2.2 Add the consumer compatibility type test and adapt existing type usage without weakening runtime assertions.
- [x] 2.3 Generate an API report candidate in a temporary directory and present its diff for explicit review; do not update the baseline without approval. The candidate was approved and applied.
- [x] 2.4 Run focused checks, `bun run verify:fast` and applicable project checks; record actual results without publishing. `bun run verify:fast` passed with Bun 1.5.0 (1,448 tests passed, one skipped); distribution and isolated consumer checks passed.
