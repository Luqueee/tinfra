---
'tinfra': patch
---

- The `host network` check of `runContainerConformance` now requires the container to serve a token written for that run. Another process that happened to take the same free port can no longer make a runtime that ignores `network: 'host'` pass the check.
