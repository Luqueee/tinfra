---
'tinfra': patch
---

A failing cleanup no longer hides why a test or `run` failed. Before, you only saw the cleanup error. Now you get both: your error first, then the cleanup one.
