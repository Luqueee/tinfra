# Evidence and code samples

## Choose the target before the example

For an install from npm, document what ships. For a checkout task, state that it requires the checkout. Do not mix the two. Keep the resolved version, commit, runtime and command output in review notes; do not put Tinfra release numbers in reader-facing prose or commands. Compatibility constraints such as `vitest@5` belong where they affect the choice.

From the repository root, compare:

```sh
npm view tinfra version peerDependencies engines --json
npm view @tinfra/cli version
git show HEAD:packages/tinfra/package.json
```

Run `npm ls tinfra` in the consumer project when diagnosing an installation. Check each affected package independently, including adapters and optional peers. Compare `website/src/data/tinfra-release.json` with the intended release; metadata is not proof of behavior. If HEAD differs, inspect the published package in an empty directory with `npm pack tinfra@<resolved-version>` after substituting the recorded version. Read its exports and declarations. Never document a future feature as available. Mark preview behavior next to its first use, including what can change.

| Claim                                           | Cross-check                                                                                                                                                           |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public import, overload, type, default or error | Affected package's `package.json` exports and `etc/*.api.md`, shipped declarations, implementation and tests. A union of allowed values does not establish a default. |
| CLI syntax and effects                          | `packages/cli/src/commands/options.ts`, command implementation, `packages/cli/test/`, published help and an actual invocation, including the failing path.            |
| Behavior and ownership                          | Relevant `openspec/specs/`, accepted decisions, public contract, runtime code and consumer tests. A proposal is not evidence that a feature shipped.                  |
| Runtime and external tools                      | Root `packageManager`, package peer ranges, README, example manifests, CI and a clean run. Distinguish a tested runtime from a minimum requirement.                   |

Use `git show HEAD:<path>` for committed evidence. Record any local edits separately. If sources disagree, narrow the claim or stop publication of that claim until resolved.

## Run the reader's path

Use a disposable directory outside the working tree. Inspect scripts, configuration and plugins first: they execute code. Do not run untrusted projects, use production endpoints, expose credentials, or clean up someone else's resources. Use a disposable local service for writes.

For the installed CLI, start with the actual public command in an empty directory:

```sh
npx tinfra create demo
cd tinfra-demo
npm test
```

For a repository example, export the intended revision instead. Some example scripts remove generated directories. Check the command in the root manifest before running it.

```sh
copy=$(mktemp -d)
git archive HEAD | tar -x -C "$copy"
cd "$copy"
bun install --frozen-lockfile
bun run example:database
```

The database example requires Docker; the first run may download images. Check Go for the checkout retry example, the Compose plugin for Compose and browser installations for browser tests. Do not make these prerequisites global. Confirm cleanup of the resources created by the run, especially on failure.

Use the supported project command for managed resources. A standalone `http.client` call against an existing server does not require Tinfra to start that server. Check how the specific example obtains its session before recommending a runner. Prefer the public high-level APIs and inferred test bindings; omit `needs` and `inferNeeds` in ordinary examples. If the example cannot work that way, choose a supported idiom rather than silently deleting a required option.

## Decide what the test proves

Identify the initial state, action and observable difference. Ask which bug could still pass the assertion. A URL prefix does not prove a connection. Reading a key immediately does not prove expiration. A successful retry does not rule out a second invoice. Show a stronger assertion or make a smaller claim. When practical, change one condition, observe the intended failure, restore it and rerun. Do not call two sequential tests a concurrency test.

Report separately what was read, type-checked and executed. If a dependency is unavailable, state the precise gap; do not make up a transcript. A draft can carry `[VERIFY: missing evidence]` privately. Remove or verify the claim before publication.

## Present the sample

- Use public imports, realistic inputs and the fewest options that demonstrate the decision. Include the config and local helpers or link to their exact source and label the excerpt. Run trimmed examples again. Never present an excerpt as a standalone project.
- Follow a name from declaration to use. A local variable does not register a binding. When the prose refers to `inventory.url`, show where the project binds `inventory` and which resource provides `url`. For copied state, describe what the template contains rather than assuming it is empty.
- Establish the file, prerequisite or intended observation before the block. The title or previous paragraph may already do this. Afterward explain what the reader cannot infer from the code. State who starts, waits, resets and releases a resource when relevant.
- Use fenced Markdown with the language first, e.g. ` ```ts title="users.test.ts" {4,6-7} `. Recount marked lines after edits. Give each file its own block. The copy button copies every line: no shell prompts or output in commands. Explain any unavoidable placeholder first. Read secrets from the environment.
- Copy real output into a separate `text` fence. Mark omissions with `…` and name variable fields. Never rewrite a diagnostic, invent timings or use a success message from a different run. If a command is silent, identify the resulting file or state instead.
