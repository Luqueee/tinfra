---
'tinfra': minor
---

`tinfra test --output` now fails before it starts a resource when a `package.json` import, a `tsconfig.json` path or a Vitest alias still points into the configured output folder. Before, a test could use the contract of one folder while the run used the other.

If it fails, point the alias that the error names at the folder of the run, or run without `--output`.
