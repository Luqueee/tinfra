---
'tinfra': minor
'@tinfra/workspaces': minor
'@tinfra/kit': minor
---

Use `startupTimeoutMs` instead of `timeoutMs` on bindings, resources, components and workspaces. This deadline includes acquisition, readiness and required preparation. Keep `ready.timeoutMs` for the probe itself. The earlier deadline wins, and cleanup retains its own budget.

Use `all` to require several readiness checks together, or `any` to accept the first successful alternative. Containers can wait for a current-start log message, an image health check or a custom probe. A missing image health check is an error even in `any`; Tinfra never substitutes a TCP check for it.

Kit version 2 manifests support nested groups, exact HTTP status checks and container image health. Every branch must be valid before writing or running the manifest. Use TypeScript instead of a manifest for callbacks or log patterns.
