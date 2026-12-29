---
'tinfra': patch
---

When `atOnce()` or `survives()` fails, the error now points at the line of your test instead of at the inside of Tinfra. `atOnce()` also shows what `read` returned when only what was accepted differs.
