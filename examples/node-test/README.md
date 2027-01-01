# node-test

A project like [object](../object), run with `node:test` instead of Vitest. The test bodies are the same; only the runner passed to `t.test` changes, which is what makes the runner a port.

```
bun run example:node-test
```

`tinfra test --runner=node:test` serves the resources of the run and starts `node --test`; each file asks that host for what it needs, so a resource starts once. Needs Node 24 or later, which runs TypeScript natively.

The test imports the project as `#project` (see `package.json`) because Node resolves relative imports of TypeScript only with the extension, and the repository keeps them extensionless.
