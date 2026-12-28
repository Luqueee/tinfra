---
'tinfra': minor
'@tinfra/kit': minor
'@tinfra/cli': minor
---

Components can now be downloaded on demand and shared, verified, between the projects of one user. `tinfra` and `@tinfra/kit` add `httpArtifacts`, `jsdelivr`, `npmRegistry` and `cache.pull/list/verify/remove/prune`, `defineComponent` also takes a packed descriptor, and the CLI adds `tinfra cache`. `TINFRA_OFFLINE=1` forbids component downloads and `TINFRA_CACHE_DIR` moves the cache.
