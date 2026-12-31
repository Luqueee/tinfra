---
'tinfra': minor
---

Independent bindings requested on demand can now start in parallel in a test or script.

- Calls that need the same binding share one start, or its one failure. A call made while that failure is being released gets the same failure.
- In `project.run` and `project.start`, a later `get` can retry a resource that started, failed its readiness check and was successfully released. Tinfra won't retry a job, a failed value factory, a borrowed resource or a failed acquisition that never returned a lease. A test never starts a failed binding again.
- All bindings of one test or script share one session, with at most 4 resources starting at once.
- If a resource dies after it was handed out, the waiting callback fails with a `ResourceError`. Tinfra releases the session and refuses later requests.
- Closing a session cancels pending requests. Tinfra releases anything that arrives late instead of handing it to the caller.
