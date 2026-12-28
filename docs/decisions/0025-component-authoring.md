# 0025 — Authoring local components

Status: accepted.

## Context

An author who wants to ship a local service or engine has to publish an npm package, and every user pays for its files at installation. The first step away from that is to describe the files, verify them and pack them locally, with no registry.

## Decision

- **One module, `tinfra/infrastructure/components`,** holds the declaration, sources, lock, build, verify, pack, archive reader and conformance suites. Importing `tinfra` loads none of the authoring code and does no I/O.
- **New public names:** `defineComponent`, `localFiles`, `components.lock/build/verify/pack`, `ComponentError` with stable codes, `runComponentSourceConformance`, `runComponentConformance`, `loadComponents` and their types. `@tinfra/kit` re-exports them; `tinfra component <verb> <file>` only calls them.
- **A component file is trusted code.** `loadComponents` runs it with the loader of `tinfra.config.ts` and takes its default export: one component or an object of components. The architecture rules forbid a non-literal `import()`, so the CLI cannot load files itself.
- **Trust:** `components.lock` pins inputs; the descriptor outside the archive holds its digest. The content identity covers only packaged names, versions, files and target. Integrity is not a sandbox.
- **Limits:** 4096 files, 256 MiB per file, 512 MiB in total and per archive, enforced while streaming.
- **Conformance** loads the entry in a child process with a minimal environment and a guard that refuses imports outside the component and connections outside loopback. It finds accidents, not attacks; Bun's `Bun.fetch` cannot be intercepted.
- **No recipe runs a compiler.** An author compiles beforehand; running one from a recipe is left to phase 5, with the trusted build policy.

## Alternatives rejected

- **A package per component.** It needs a publication for every change and downloads every file at installation.
- **A new package or public subpath.** Nothing here needs its own release or dependencies.
- **A third-party archive library.** A small deterministic writer and a reader that accepts only what it would write need none.

## Consequences

The declaration, lock, manifest and descriptor formats are versioned public contracts. Archives are byte-identical only on the same runtime version. Only local files are supported; there is no cache, download or execution yet.
