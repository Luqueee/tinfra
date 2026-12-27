# compose

The infrastructure of a project described by a Docker Compose file (ADR 0013).

- `compose.yaml` is plain Compose: `tinfra.config.ts` reads it with `compose('./compose.yaml', { name: 'stack' })` and every service becomes a binding of the same name. Reading never starts anything.
- A session starts the whole stack with the real `docker compose` (project `tinfra-<session>`, `up --wait`) and removes it with `down -v` when it ends, even if a test fails. Host ports are always random, so parallel sessions never collide.
- Each service offers `host` and, when it publishes ports, `port` (the first) and `port<container>`.
- `compose<Infra>` types the services and ports the callback destructures. After changing `compose.yaml`, run `npx tinfra compose stack compose.yaml --output generated` here to update `generated/stack/infra.ts`. The example checks for drift before it starts Docker.
- Needs Docker with Compose and pulls `redis:7` and `busybox:1.36` the first time. It is not part of CI; run it by hand.

```sh
bun run example:compose   # at the repository root
```
