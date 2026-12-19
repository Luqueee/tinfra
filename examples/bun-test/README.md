# bun-test

The same project as [node-test](../node-test), run with `bun test`. The test bodies are the same; only the runner passed to `lq.test` changes (`bunTest` from `tinfra/bun`).

```
bun run example:bun-test
```

`tinfra test --runner=bun` acquires the resources once and starts `bun test`; each file attaches to them through `TINFRA_OUTPUTS`. Needs `bun` on the `PATH`.
