---
tinfra: minor
---

TypeSpec is its own source kind: replace `{ kind: 'openapi', files: ['main.tsp'] }` with `{ kind: 'typespec', entry: 'main.tsp' }`. An `openapi` source that names a `.tsp` file now fails, and its contract is imported again on every `generate` and `check` instead of being cached.
