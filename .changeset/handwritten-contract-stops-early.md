---
'tinfra': patch
---

`tinfra generate` now stops before writing anything when a `contract.ts` was written by hand. Before, it could write the files of earlier bindings and then fail.
