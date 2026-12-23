---
'tinfra': minor
---

Add `network()` and `net.survives()`, which check that an application keeps its promises when a call to another service fails, its reply is lost, two clients act at once or the data changes slightly. It is a preview: its API may change in a minor version.
