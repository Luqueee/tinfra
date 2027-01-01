---
'tinfra': minor
'@tinfra/cli': minor
---

`tinfra generate` now also writes `.tinfra/project.mjs` and `project.d.mts` for a project with an HTTP source binding. Import `project` from it in tests: `project.test(vitest)` gives each generated client its type, so `api.client as HttpClient<typeof contract>` is no longer needed. Keep importing `tinfra.config.ts` everywhere else; the configuration must not import the view.

`generateProjects` and `checkProjects` return one more entry, named `project view`. `--only` and `only` now also limit which source contracts are generated and checked: those of the named bindings, of the bindings they need, and of every web binding.

Fixed: Express and Fastify source discovery lost its cache when a test mentioned `.tinfra/`.
