# Plan

## Scope and decisions

Expose the real gRPC deadline in the server handler context for the existing `grpc-client` capability, preserving protocol fidelity under ADR 0005. The user approved the public API change: `CallContext.deadline` is a number of Unix epoch milliseconds, or `Infinity` when there is no deadline. Read the value from the transport, not from metadata or a reconstructed timeout. Do not publish packages.

## Phase 1: Expose the transport deadline

**Contracts:** Add `readonly deadline: number` to the exported `CallContext`; no wire contract changes.

**Tests:** Exercise real unary calls with and without a deadline and a streaming call with a finite deadline. Retain the existing metadata and cancellation checks.

- [x] 1.1 Add the deadline to the common server call context using the transport's `getDeadline()` for every method kind.
- [x] 1.2 Add focused real-client/server tests for finite and absent deadlines, including streaming, and verify metadata and cancellation remain intact.
- [x] 1.3 Run the focused tests and applicable project checks, recording results without publishing. `bun run verify:fast` passed with Bun 1.5.0 (1,448 tests passed, one skipped).
