# bun-test

A project like [object](../object), run with Bun's test runner instead of Vitest. The test bodies are the same; only the runner passed to `t.test` changes, which is what makes the runner a port.

```
bun run example:bun-test
```

`tinfra test --runner=bun:test` serves the resources of the run and starts `bun test --isolate`; each file asks that host for what it needs, so a resource starts once. Needs Bun on the `PATH`. Bun imports TypeScript, including extensionless relative imports, so the test imports `./tinfra.config` directly.
