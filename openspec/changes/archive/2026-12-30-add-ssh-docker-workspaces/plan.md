# Plan

## Scope and decisions

Add a runtime that runs workspaces on a Docker host the maintainer owns, reached over SSH (ADR 0017). It uses only the `ssh` command, so the host is whatever the user's SSH configuration resolves, and the endpoint is a loopback tunnel, so the endpoint rules of ADR 0016 are unchanged. The runtime is exported, unlike the Docker runtime used in the tests, because it does something `container()` does not: it runs somewhere else.

## Phase 1: The runtime

- [x] 1.1 `sshDocker(host, options?)` with the tunnel, the container lifecycle and the cleanup rules of the delta spec, registered as the `@tinfra/workspaces/ssh-docker` module.
- [x] 1.2 Hermetic tests with a stand-in `ssh` that also runs the conformance suite; updated API baseline and package README; ADR 0017.
- [x] 1.3 Verify against a real host: conformance suite and HTTP traffic through the tunnel against a Docker host in an LXC container on a Proxmox node, with no container or tunnel left behind.
