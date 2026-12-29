---
'tinfra': minor
---

`atOnce()` and `survives()` now see a refusal that a typed client reports without throwing, as `client.result()`, `client.raw()` and generated clients do. Before, a 4xx or 5xx returned that way counted as accepted, so a test could pass although the application had refused every request.
