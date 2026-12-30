# Run a service that listens on a Unix socket

A service whose only interface is a Unix domain socket (a host daemon, a local gRPC server) could not declare a real readiness check: `started` only waits for a settling time, and `http`/`tcp` need a loopback port. It also had no way to receive a configuration file written before it starts.

## Phase 1 — Socket readiness and generated files

- [x] Add `ready: { type: 'socket', path }` to `service()`: ready once a connection to the socket succeeds; the resource exposes `socket`.
- [x] Add `files` and the `{dir}` placeholder: a private, owner-only directory per run, removed when the process stops or fails to start.
- [x] Export `SocketReady`, update the API report and test readiness, file contents, cleanup and an early exit.
