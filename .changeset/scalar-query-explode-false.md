---
'tinfra': patch
---

`tinfra generate` now accepts `explode: false` on a scalar OpenAPI query parameter, which sends the same request as `explode: true`. It failed with `only form/explode query parameters are supported`. Arrays with `explode: false` are still rejected.
