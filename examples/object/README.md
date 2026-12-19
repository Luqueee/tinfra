# object

The smallest project built with the `tinfra` object.

- `tinfra.config.ts` declares what the tests need: a borrowed database (`external`), a service that reads its URL (`ref`), two values. A value is something your tests need that Tinfra creates and cleans up for you, and `scope` says how often: `scratch` is a directory created for each test and removed with `dispose` when the test ends (`scope: 'test'`), and `admin` is a user built once per worker and shared by every test (`scope: 'session'`).
- `session.test.ts` shows the difference: two tests see the same `admin` and different `scratch` directories.
- `users.test.ts` binds Vitest with `t.test(vitest)` and asks for what it needs with `needs`; the callback receives exactly those bindings, typed.
- The service is `../servers/echo.ts`.

```sh
bun run example:object   # at the repository root
```
