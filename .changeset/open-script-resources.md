---
'tinfra': minor
---

Scripts can now start with a selection and ask for more bindings without starting a second environment.

- Replace `t.start(['api'])` and `t.up({ needs: ['api'] })` with `await using env = await t.start({ needs: ['api'] })`. Read `env.values.api` instead of `env.api`. Use `env.get('db')` or `env.get(['db', 'api'])` instead of `env.use`. Start with `needs: []` for a script that might not request anything.
- `await using` releases the environment. The manual alternative is `await env.close()` instead of `stop()`. A failed manual close does not throw the same failure again at scope exit.
- `t.run({ needs: ['api'] }, async ({ api }, { get, signal }) => ...)` receives the selected bindings first. The second argument replaces the script's `use` callback and carries the cancellation signal. `StackHandle`, `StackOptions`, `StackUse` and `UseBindings` are no longer exported.
- For a manual integration, move `t.host` and `t.session` to `t.runtime.host` and `t.runtime.session`. Import a stack with `t.include(compose(...))`. `t.use` registers a capability such as `docker()`.
- Import `open` from `tinfra` to start one self-contained resource. For example, `await using db = await open(postgres(), { plugins: [docker()] })` gives you `db.url`. Bind resources to a project if they refer to one another.
- `network(options)` now declares the proxy without opening a port. Replace `await network(options)` with `await open(network(options))`. In a project, each test gets its own controller by default. Give other services its address with `ref(net, 'billing')`; tests read it as `net.url.billing`.
