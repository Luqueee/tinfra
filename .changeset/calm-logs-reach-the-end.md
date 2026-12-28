---
'tinfra': patch
'@tinfra/kit': patch
---

When a component fails to start, the error now always includes the last lines the component printed. Some of them could be missing before.
