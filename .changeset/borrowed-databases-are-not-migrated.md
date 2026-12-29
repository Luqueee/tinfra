---
'tinfra': patch
---

`introspect` no longer runs a migration on a borrowed database, such as one made from `external()`. It rejects and asks you to migrate it yourself.
