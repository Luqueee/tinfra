---
'tinfra': patch
---

Gin and Fiber discovery no longer fails when compiling the Go dependencies takes longer than 30 seconds, as with a cold build cache in CI. `go env` and `go list` now have 5 minutes and the analysis keeps 30 seconds; an explicit `analyzer` executable has 5 minutes 30 seconds for both.
