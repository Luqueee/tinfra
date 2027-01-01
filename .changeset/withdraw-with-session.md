---
'tinfra': minor
'@tinfra/kit': minor
---

Breaking: `withSession` and its types `Session` and `SessionOptions` are gone. Bind the resources to a project and open a session, which its owner closes:

```ts
// Before
await withSession({ db: postgres() }, async (session) => use(session.outputs.db.url), {
  capabilities: { containers: docker() },
});

// Now
const project = tinfra.use(docker()).bind('db', postgres());
await using session = await project.runtime.session(['db']);
await use(session.values.db.url);
```

`open(postgres(), { plugins: [docker()] })` is shorter for one resource.
