---
'tinfra': minor
'@tinfra/kit': minor
'@tinfra/cli': minor
---

A component can now run as a service of your project, as a local process and without a container. `tinfra` and `@tinfra/kit` add `defineComponentResource`, `projectComponents` and `runComponentResourceConformance`, and `tinfra cache pull` without a file preloads the components of your bindings (`--only=<binding>,...`). Component code is trusted code that runs with your user's privileges; it is not sandboxed.
