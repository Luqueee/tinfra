---
'tinfra': patch
---

In one test, a `get` that failed because a dependency did not start now fails the same way when it is
asked again. A client that fails no longer makes `get` start another copy of the resources that are
already up.
