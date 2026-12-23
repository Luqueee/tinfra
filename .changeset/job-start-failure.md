---
'tinfra': patch
---

A `job` whose command cannot start (a missing executable or a `cwd` without permission) now fails the session with `Job "<id>" could not start: <reason>` instead of waiting forever.
