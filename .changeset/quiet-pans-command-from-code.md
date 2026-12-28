---
'tinfra': minor
'@tinfra/kit': minor
'@tinfra/cli': minor
---

Every `tinfra` command can now be run from code, without installing the CLI or parsing its output. `tinfra` adds `addProject` and `createDemo`, and `composeInfra` accepts a `signal`. `@tinfra/kit` exports the same operations as `tinfra`: `addProject`, `createDemo`, `generateProjects`, `checkProjects`, `testProjects`, `introspectProject`, `composeInfra`, `doctorProjects`, `cleanProjects` and `discoverWeb`. These functions never print, prompt or exit: they ask through `ask`, report through callbacks and fail with a `KitError` code such as `answer-required`.
