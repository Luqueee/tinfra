---
'tinfra': patch
---

Closing a Redis, Valkey or Dragonfly client now releases the subscriber connection even when the server has not yet confirmed a channel or pattern. The pending `subscribe` call rejects and a late confirmation cannot leave a listener behind.
