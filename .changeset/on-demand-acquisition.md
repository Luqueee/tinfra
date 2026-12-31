---
'tinfra': minor
---

Bindings asked for on demand (a `test` without `needs`, `project.run` and `project.up`) now start at the same time when they do not need each other.

- Calls that need the same binding share one start, or its one failure. A call made while that failure is being released gets the same failure.
- In `project.run` and `project.up`, a later call can start a binding again when releasing it proves that nothing was left behind: its resource had arrived and failed to become ready. A job, a value factory that failed, a borrowed resource and an acquire that failed without handing anything back never run again. A `test` never starts a failed binding again.
- All bindings of one test or stack share one session, with at most 4 resources starting at once.
- A resource that dies after it was handed out now ends the test or stack: the waiting callback fails with a `ResourceError`, everything is released and later `use` calls are refused.
- Closing while a `use` is still starting cancels it, and nothing that arrives late is handed out.
