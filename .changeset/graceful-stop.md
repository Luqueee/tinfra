---
'tinfra': minor
---

Releasing a container or a process now stops it before removing it, so it can write what it holds. This is also how one that started and then failed its readiness check is released. It gets its stop signal and a grace to exit, within the cleanup deadline; past either one it is killed. Once the deadline has passed, nothing waits for the grace.

- The grace is 10 seconds for a process, and `stopTimeoutMs`, 10 seconds by default, for a container, with the Docker CLI, the Engine API and Testcontainers alike.
- A Compose stack gives each service its own `stop_grace_period`.
- What a start that failed left half made gets no grace: the engine removes a container that never came up by force, and a Compose stack that failed to come up is taken down at once.

- `stopTimeout`, in seconds, is now `stopTimeoutMs`, in milliseconds, on `container` options and `ContainerSpec`. It is a whole number from 0 to 2,147,483,647, checked before anything starts. Engines that count in seconds get it rounded up.
- A custom engine's `RunningContainer.remove` must still remove the container when its `signal` is already aborted: that means skip the grace. `conformance.container` checks it.
- A container that stubbornly ignores `SIGTERM` now takes its whole grace to remove. Set `stopTimeoutMs: 0` if it holds nothing worth writing.
- A failure to stop or remove is no longer lost when a start or a run also fails or is cancelled: the original failure comes first, and each cleanup failure after it, once.
