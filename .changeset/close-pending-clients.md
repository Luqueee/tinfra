---
'tinfra': patch
---

If you close a session while a test client is still starting, Tinfra waits for the factory and disposes the client if it arrives. That wait counts toward `cleanupTimeoutMs`. A factory that never settles now causes a cleanup timeout. Make the factory respond to its `signal`.

When two bindings fail to start, their shared dependencies stay available until both cleanups finish. Each caller gets the failure of the binding it requested. Cancelling a migration no longer reports a cleanup failure if a process group briefly refuses a status check and then disappears within the deadline.
