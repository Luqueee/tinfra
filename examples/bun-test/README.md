# bun-test

A project like [object](../object), run with Bun's test runner instead of Vitest. The test bodies are the same; only the runner passed to `t.test` changes, which is what makes the runner a port.

```
bun run example:bun-test
```

`tinfra test --runner=bun:test` acquires the resources once and starts `bun test --isolate`; each file attaches to them through `TINFRA_OUTPUTS`. Needs Bun on the `PATH`. Bun imports TypeScript, including extensionless relative imports, so the test imports `./tinfra.config` directly.
