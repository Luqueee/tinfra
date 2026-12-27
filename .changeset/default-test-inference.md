---
'tinfra': minor
---

`tinfra test` now starts only the bindings destructured by inline test callbacks and their dependencies. Declare `const test = t.test(runner)` in the test file. If you register tests through shared wrappers or rely on starting every resource, set `.testing({ inferNeeds: false })` to keep the previous behavior.
