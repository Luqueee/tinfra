# Scaffold proposals

Preview a package, adapter or feature (no files are written by default):

```sh
bun run scaffold:package --name example --profile foundation --module project
bun run scaffold:adapter --name example --profile adapter --module request
bun run scaffold:feature --package tinfra --name example
```

To write a proposal, supply actual source files with `--entry <path> --implementation <path> --test <path> --write`; package and adapter proposals also require `--package-entry <path>`. The package entry becomes `src/index.ts`; the module entry and implementation become `src/<module>/index.ts` and `src/<module>/model.ts`. A feature uses its name as the module. Tests belong at `test/<module>/<name>.test.ts`. Write imports for those destination paths. Without source inputs, preview shows the boundary and supporting configuration only; it cannot be written.

Existing targets are never overwritten. The JSON output includes a proposed boundary and its files; save it for maintainer review. No workspace, policy, dependency or registry entry is changed or approved automatically. New boundaries and public exports require maintainer approval and corresponding reviewed configuration before repository validation can pass. The scaffold does not run validation; after review, validate the supplied code and configuration with the applicable repository checks.

Run scaffold tests with `CI=false bun test tooling/scaffold/test/proposal`. After approval and configuration, run the applicable repository validation commands.
