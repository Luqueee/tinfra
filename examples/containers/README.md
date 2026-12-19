# containers

A real Postgres in Docker, shared by the service and the tests.

- `tinfra.config.ts` has the whole project; `db.test.ts` has the tests and binds Vitest with `t.test(vitest)`; the service is `../servers/echo.ts`.
- `docker()` registers the container runtime; `postgres()` is a resource that uses it.
- The database is owned by the session: it starts once for the run and is removed when the run ends, even if a test fails.
- Needs Docker and pulls `postgres:17` the first time. It is not part of CI; run it by hand.

```sh
bun run example:containers   # at the repository root
```
