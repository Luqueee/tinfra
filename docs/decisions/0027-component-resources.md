# 0027 — Component resources

Status: accepted.

## Context

ADR 0025 and 0026 pack, verify and share a component, but nothing runs one. A service that needs no container should still be a normal resource: bound, referenced, ready, released, `fresh` per test, and authored outside this repository.

## Decision

- **One declaration**, `defineComponentResource`, over a component, an entry and named outputs. It is inspectable without fetching or importing, and takes the driver ports of container resources.
- **A module of its own**, `infrastructure/service-resources`: `resources/` holds one subdirectory per technology, and this is not one.
- **One local process per instance**, started under the existing process guard from the verified cache directory, with no auto-install, no env files and no inherited environment. It cannot outlive its owner.
- **A versioned protocol**: the entry exports `protocol = 1` and `start`. One start line on stdin; exactly one bounded `ready` or `failed` message on a separate descriptor, so engine logs cannot corrupt it.
- **State** lives in a private temporary directory per instance with an owner record. The existing sweep and `tinfra clean` remove only what a provably gone owner left.
- **Preloading** is `projectComponents` plus `cache.pull`, which `tinfra cache pull` only calls.
- **New public names:** `defineComponentResource`, `projectComponents`, `runComponentResourceConformance` and their types, re-exported by `@tinfra/kit`.

## Alternatives rejected

- **Importing the entry into the test process.** A blocked event loop would stop the service, and a crash would take the tests with it.
- **Messages on stdout.** Native engines write there.
- **A port passed in by Tinfra.** Choosing a free port before the service listens is a race; the service reports the one it got.
- **A project argument on `cache.pull`.** The cache would load project configuration.

## Consequences

The protocol is a versioned contract for third-party authors. Every instance costs a process start. Component code is trusted code with the user's privileges: neither the separate process nor integrity verification is a sandbox. Project components that lock declarations must share one `components.lock` to be preloaded in one pull.
