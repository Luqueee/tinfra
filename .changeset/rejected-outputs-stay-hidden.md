---
'tinfra': patch
---

A component that reports wrong outputs no longer shows their values in the error. Before, a password could appear in the log at the end of the message. Now it reads `[redacted]`. Values shorter than 4 characters, and those of a reply that Tinfra cannot read, are still not hidden.
