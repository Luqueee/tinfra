---
'tinfra': minor
'@tinfra/kit': minor
'@tinfra/cli': minor
---

A local component can now be locked, built, verified and packed without publishing a package. `tinfra` and `@tinfra/kit` add `defineComponent`, `localFiles`, `loadComponents`, `components`, `ComponentError`, `runComponentSourceConformance` and `runComponentConformance`, and the CLI adds `tinfra component <lock|build|verify|pack> <file>`.
