---
'tinfra': patch
---

Cancelling a migration no longer counts a late confirmation as a successful cleanup. If the process group refuses the final signal once time has run out, the error keeps the cancellation first and reports the unconfirmed stop with the permission error as its cause.
