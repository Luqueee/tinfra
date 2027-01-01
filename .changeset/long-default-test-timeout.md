---
'tinfra': minor
---

`tinfra test` and `testProjects` now give a Vitest or Bun test 60 seconds when your project sets no
limit, so that the first start of a container fits in it. A limit you set still applies. Vitest
configs with `test.projects`, and `vitest` or `bun test` run directly, keep their own limit.
