---
'tinfra': patch
---

`tinfra test` now loads the Vitest installed in the project. In a project without `@tinfra/cli`, it failed with `Cannot find package 'vitest'`.
