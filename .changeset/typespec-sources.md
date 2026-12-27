---
'tinfra': patch
---

`source.openapi.files` and `importOpenApi` accept TypeSpec `.tsp` files. They are compiled with the `@typespec/compiler` and `@typespec/openapi3` installed in your project (optional peer dependencies) and imported as OpenAPI 3.1. Compiling runs the libraries your files import.
