---
'tinfra': minor
---

The report of `net.survives` gives how long it took as `durationMs`, in whole milliseconds, and no longer as `seconds`. It is rounded to the nearest millisecond. For seconds, use `report.durationMs / 1000`. The text of the report still shows seconds.
