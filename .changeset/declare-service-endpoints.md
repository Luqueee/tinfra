---
'tinfra': minor
'@tinfra/kit': minor
'@tinfra/cli': minor
---

Use `listen: { env: 'PORT' }` to give a service a free port, or `listen: { port: 8080 }` for a fixed one. Environment strings containing `{port}` now stay literal. Command arguments still accept `{port}`.

Name each container listener in `endpoints`, for example `endpoints: { url: { protocol: 'http', port: 80 } }`. Only declared endpoints and `expose` keys become outputs. Replace `binds` and `volumes` with `mounts`. For a built-in database or cache, move execution options under `container`, for example `postgres({ container: { image: 'postgres:17' } })`.

Rebuild saved Kit manifests with `manifest.plan()` for version 2. Validation, writing and probes reject version 1 before running any commands or pulling images. `tinfra add` uses the new declarations and leaves the config unchanged when it cannot identify a container port or infer how to check readiness.
