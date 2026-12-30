---
'tinfra': patch
---

`tinfra test` with Vitest could pass although the run had failed: a reporter or a shutdown step threw an empty value such as `undefined` or `0`, a global setup exited the process early, or the error message was very large. It now passes only after Vitest reports success, and otherwise fails and says why. When both the run and the shutdown fail, you see both errors.
