---
'tinfra': minor
---

TypeScript now distinguishes bindings you always request from those a dynamic `needs` list might omit. Check optional bindings before using them in scripts, tests, value factories and manual scopes. To keep a fixed list precise when you store it in a variable, write `const needs = ['api'] as const`. A value factory without `needs` receives no bindings.

If you publish a wrapper that accepts a generic list, TypeScript can name the resulting selection with `import type { Requested } from 'tinfra'`.
