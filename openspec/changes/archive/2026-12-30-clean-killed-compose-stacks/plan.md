# Clean up the Compose stack of a killed run

A run killed with `kill -9` left the containers and the network of its Compose stack behind. `tinfra clean` did not see them, because they had no `tinfra.owner` label. Containers started through `docker()` were already covered by a reaper.

## Decisions

1. **The same reaper as `docker()`,** instead of a sweep at the next run. It works without another run, removes the network too, and also covers projects that use only Compose and register no container platform.
2. **A reaper that cannot start is a warning, not a failure.** `docker()` fails and offers `reaper: false`. Compose has no such option, so failing would break projects that work today, for example with a remote daemon.
3. **Order and waiting stay with Docker.** Code and Compose give the same services, not the same `plan()`: `depends_on` is applied by Docker Compose, which starts the whole file. The specification and ADR 0012 and 0013 promised "the same plan"; they now say what is compared.

4. **Compose follows the Docker of the process.** It ignored `DOCKER_CONTEXT` and `DOCKER_CONFIG`, so the stack and its reaper could use different daemons. A `.env` that chooses another daemon still works, without a reaper and with the warning.

## Phase 1 — Remove what a killed run leaves

- [x] Start the reaper before the first stack of a process, and label its services and network.
- [x] Prove it with real Docker: kill the owner and see no container and no network left.
- [x] Correct the specification, both ADRs and the guide.
