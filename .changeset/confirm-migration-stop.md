---
'tinfra': patch
---

Cancelling a migration on macOS no longer reports a transient permission error if the process group disappears within the cleanup deadline. If Tinfra cannot confirm the group stopped, you get the original cancellation followed by the cleanup failure and its cause.
