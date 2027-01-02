# Execution plan

How the eleven phases of [plan.md](plan.md) are implemented in parallel. `plan.md` says **what** each phase does and tests. This file says **in which order, by whom and in which branch**, and where the work stands.

## Resume here

This file and `plan.md` are enough to continue from a new session. No conversation is needed.

1. Read [Progress](#progress): it names the current wave, the open blocks and the next step.
2. Check it against the repository: `git fetch`, `gh pr list --base redesign/0.12 --state all` and `wt list`. If they disagree, the repository is right: correct this file first.
3. Read the blocks of the current wave, the contracts that they use and the record of their lane.
4. **Start a wave only with the maintainer's explicit authorization for that wave.** Approving one does not approve the next.

This file in `main` and the branch `redesign/0.12` in `origin` mean that wave 0 is finished.

## Approved rules

The maintainer approved these on 2026-12-30:

- **Order exception.** [AGENTS.md](../../../AGENTS.md) says to apply one phase at a time and stop after each one. This change is an exception: phases are split into blocks that run in parallel, and the review stop is at the end of each **wave**. It holds only for `redesign-public-api` and ends with 0.12. `AGENTS.md` does not change.
- **What the exception does not relax.** Every PR passes its own checks and its own review. Every wave passes joint tests with installed packages. Lint, types, architecture, API and release policies stay as they are.
- **Subagents.** Up to four at once, only for this redesign. Each one keeps its lane and its context between waves.
- **A shared contract that changes** stops only the blocks that use it, until it is settled.
- **`packages/tinfra/src/protocols/checks`** is the home of the checks. Its core stays independent of concrete protocols, browsers and runners.

For wave 1, on 2026-12-30, they also asked for:

- **A review of the API before 1B merges.** The coordinator shows the final imports, names, groups, exported types and real examples. The maintainer approves the API reports explicitly.
- **Small internal contracts.** Each abstraction of 1C has known consumers and type tests. Nothing serves a hypothetical need, and nothing is exported publicly.
- **Joint tests on the exact commit.** They use packages built from the integrated commit of the wave and prove which CLI ran.

Each of these still needs its own approval: every wave, API reports, public entries, dependencies, policy exceptions, the values to measure, the merge to `main` and the publication.

## Dependencies

Most phases have a **core**, which lives in its own folders, and an **integration**, which touches shared files. The cores of HTTP, checks, data and key-value import almost nothing from the environment or the runners, so they can go first.

```mermaid
graph TD
  W0[Wave 0: canonical sync, #284, shared branch] --> P1[1 Public entries]
  P1 --> C[1C Internal contracts]
  C --> K4[4K HTTP core]
  K4 --> E[1E Shared error family]
  E --> P2[2 Environment]
  C --> K6[6K Checks core]
  C --> K8[8K and 9K Data cores]
  P2 --> P3[3 Runners]
  P2 --> I4[4I HTTP integration]
  K4 --> I4
  I4 --> P5[5 gRPC]
  P3 --> P5
  P2 --> I8[8I and 9I Data integration]
  K8 --> I8
  I4 --> I8
  P2 --> P10[10 Web sessions]
  I4 --> P10
  K6 --> F6[6F Faults and proxy]
  F6 --> I6[6T and 6I Checks integration]
  P3 --> I6
  I4 --> I6
  P5 --> I6
  K6 --> K7[7K Concurrency core]
  K7 --> I7[7I Concurrency integration]
  I6 --> I7
  I6 --> P11[11 Browser exchanges]
  P10 --> P11
  I7 --> R[0.12 candidate]
  P11 --> R
  I8 --> R
  classDef critical stroke-width:4px
  class W0,P1,C,K4,E,P2,P3,I6,P11,R critical
```

**Critical path** (thick border): wave 0 → 1 → 1C → 4K → 1E → 2 → 3 → 6 → 11 → candidate. A delay there delays 0.12. The branch 4I → 5 → 6 is almost as tight.

The order comes from imports, file limits and the phases. If a block needs something missing here, correct the diagram before continuing.

## Internal contracts

Block 1C fixes them in one short PR, with types and type tests and no behavior. They are internal: none is a public entry.

| Contract                | What it fixes                                                                                             | Used by           |
| ----------------------- | --------------------------------------------------------------------------------------------------------- | ----------------- |
| C1 Client connection    | How a client attaches to a resource, its endpoints and the address each consumer sees                     | 2, 4, 5, 8, 9, 10 |
| C2 Operation            | The shape shared by HTTP and gRPC operations, their input and their typed result                          | 4, 5, 6, 11       |
| C3 Outcome and evidence | Refused, crashed, transport failure or unclassified; safe label, received trailers and who ended the call | 4, 5, 6, 7, 11    |
| C4 Runner and host      | The runner port, the connection of the host, cancellation and the shared budget                           | 3, 6, 7           |
| C5 Injected fault       | Activation, use and attribution: which submission a fault reached, or that it cannot be proven            | 6, 7, 11          |
| C6 Generated code       | Format, version, public imports that it emits and the refusal of old formats                              | 4, 5, 8, 10       |
| C7 Errors               | Classes, codes and the data that `TinfraError.diagnose` may show                                          | All               |

**Independence of the checks core.** `protocols/checks` receives outcomes through C3, faults through C5 and the runner through C4. HTTP, gRPC, network, browser and runner modules may depend on the core, never the reverse. The dependency list of the module in `tooling/policies/registry.json` enforces it: it names no client, network, web or runner module. Block 1C decides where protocol classifiers are connected and keeps that rule. A block that cannot respect it stops.

**When a contract has to change:**

1. The block that finds the problem stops and gives the case that the contract cannot express.
2. The coordinator lists the affected blocks with the table above. Only those stop.
3. The change goes in its own PR, `redesign/contract-<name>`, with its type tests. If it changes something approved, the maintainer decides first.
4. After the merge, the affected branches bring in the shared branch and continue. The [log](#log) records the change and its reason.

## Waves

A block is one PR, or a few if it is large. A checkbox of `plan.md` is ticked when every block that covers it is merged.

### Lanes

| Lane             | Responsibility                                                                 | Main folders                                                                                                |
| ---------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Coordinator      | Contracts, shared files, review of each diff, git, PRs, integration, this file | See [shared files](#shared-files)                                                                           |
| A · Environment  | Composition, acquisition, runners and hosts                                    | `runtime/{environment,execution,resources}`, `project/test-run`                                             |
| B · Protocols    | HTTP, gRPC, sources and generation                                             | `protocols/{contracts,clients/http,clients/rpc}`, `sources`, `artifacts`, `project/generation`              |
| C · Checks       | Outcomes, budgets, faults and concurrency                                      | `protocols/{checks,network,at-once}`                                                                        |
| D · Data and web | Databases, key-value and browsers                                              | `runtime/databases`, `infrastructure/drivers`, `protocols/clients/{web,web-engines}`, `project/observation` |

The paths are under `packages/tinfra/src`. Each lane also owns the tests and guides of its folders.

### Blocks

| Wave | Block                                                            | Lane        | Tasks of `plan.md`                  | Starts after                         |
| ---- | ---------------------------------------------------------------- | ----------- | ----------------------------------- | ------------------------------------ |
| 1    | 1A Inventory and `effect` gates, consumer proof                  | B           | 1.1                                 | Wave 0                               |
| 1    | 1B Move the public entries                                       | A           | 1.2, 1.3                            | Wave 0; merges after 1A              |
| 1    | 1C Internal contracts                                            | Coordinator | None; C1–C7                         | 1B                                   |
| 2    | 1E Shared error family and known transport phase                 | Coordinator | C7 and C3                           | 4K                                   |
| 2    | 2 Environment                                                    | A           | 2.1–2.6                             | 1E and the approved cleanup deadline |
| 2    | 4K Contracts, HTTP client, TypeSpec source                       | B           | 4.1, 4.2 and 4.5, without bindings  | 1C                                   |
| 2    | 6K Classification, budget, `eventually`, idempotency engine      | C           | 6.1, 6.3 and 6.4, without protocols | 1C and the approved limits           |
| 2    | 8K Rows, SQL tag, documents                                      | D           | 8.1–8.3                             | 1C                                   |
| 2    | 9K Key-value and messages                                        | D           | 9.1, 9.2                            | 8K, same lane                        |
| 3    | 3 Shared infrastructure and runners                              | A           | 3.1–3.5                             | 2                                    |
| 3    | 4I Bindings, final configuration, generation                     | B           | 4.1–4.6, the rest                   | 2, 4K                                |
| 3    | 5 gRPC                                                           | B           | 5.1–5.3                             | 4I; 5.2 closes after 3               |
| 3    | 6F Faults, proxy and `when`                                      | C           | 6.1, the fault part; R5             | 6K and the approved body copy        |
| 3    | 7K Pairs and outcomes                                            | C           | 7.1                                 | 6K; after 6F, same lane              |
| 3    | 8I and 9I Bindings, generated schemas, examples                  | D           | 8.4, 9.3                            | 2, 4I                                |
| 3    | 10 Web sessions                                                  | D           | 10.1–10.3                           | 2, 4I                                |
| 4    | 6T `check.sweep` and the four process and container combinations | A           | 6.2, 6.5                            | 3, 6F                                |
| 4    | 6I Checks with real clients and cases                            | C           | 6.1, 6.3, 6.4, 6.6, the rest        | 3, 4I, 5, 6F                         |
| 4    | 7I Concurrency with real clients                                 | C           | 7.2, 7.3                            | 6I, 7K                               |
| 4    | 45X HTTP and gRPC examples and guides                            | B           | What 4.6 and 5.3 leave open         | 5                                    |
| 4    | 11 Browser exchanges                                             | D           | 11.1–11.5                           | 6I, 10                               |
| 5    | R1 Migration guide                                               | A           | 11.6                                | Wave 4                               |
| 5    | R2 Trial projects from 0.11 to 0.12                              | B           | 11.6                                | Wave 4                               |
| 5    | R3 Full fault matrix                                             | C           | 11.6                                | Wave 4                               |
| 5    | R4 Browser matrix                                                | D           | 11.6                                | Wave 4                               |

**Folders shared by two lanes in wave 3.** Lane A keeps `runtime/environment/{core,runner}` and `types/runner.ts`. Lane B takes `runtime/environment/{clients,introspect}`, the other files of `types/` and `project/config`. Lane D asks the coordinator for its changes there after 4I. In wave 2 only lane A edits `runtime/environment`.

**Full folders and files.** `packages/tinfra/src` already has its 6 folders, so nothing new goes at that level: `protocols` has 4 and takes `checks`. `protocols/network`, `runtime/execution` and `protocols/clients/web/driver` have their 8 files. `types/model.ts`, `types/runner.ts`, `tinfra.ts`, `resources/model.ts`, `generation/prepare.ts` and `execution/session.ts` have between 248 and 250 lines of a maximum of 250. Their lane splits them by responsibility before adding to them, not just to pass the limit.

### Brief of a subagent

It inherits nothing, so each brief carries: the block and its tasks; `AGENTS.md`, the deltas and the P, Q and R decisions that apply; its worktree and the folders it may edit; the contracts, which it must not change; the acceptance of the block; and the last record of its lane. It does not use git, open PRs, approve reports or start other agents. When a session ends, the next one starts the lane again with that record.

**Wave 2, C7.** `runtime/errors` is a pure module with no module dependencies. All domains use the same family; applications and other packages import `TinfraError` from `tinfra`. To keep the six-directory limit, the resource providers and processes live next to containers under `runtime/resources`. No public entry is added. Domain errors keep their own fields, and built-in codes use snake_case. The family guard identifies a Tinfra error, not its payload type.

**Wave 2, graceful stop.** The maintainer approved renaming the internal `infrastructure/engines/build` module to `infrastructure/engines/engine-api`. Docker API and Testcontainers share image builds, stop requests and confirmation of removal there. Neither adapter depends on the other. The runtime owns the deadline, grace and order of operations without knowing the engine's API or status codes.

## Branches and integration

- **Shared branch:** `redesign/0.12`, created from `main`. Nothing is written on it directly.
- **Block branch:** `redesign/<block>-<topic>`, for example `redesign/2-environment`, with a PR against the shared branch and squash merge.
- **Worktree:** one per block, inside the repository. `wt` is in `~/.local/bin`.

  ```sh
  git fetch
  wt switch --create redesign/2-environment --base origin/redesign/0.12 --no-cd -y
  cd .worktree/redesign-2-environment && bun install --frozen-lockfile
  # After the merge:
  wt remove redesign/2-environment -y
  ```

- **Order:** PRs are merged one at a time. After each merge, the open branches bring in the shared branch and repeat their focused checks before continuing.
- **Fixes in `main`:** 0.11.x continues there. The coordinator merges `main` into the shared branch with a merge commit, never with a squash PR, at the start of each wave and before the final merge. The maintainer moved the next sync forward to the close of wave 2, before its joint checks. Keep the push trigger for `redesign/0.12`, test the planner and `gate`, and leave the rulesets unchanged.
- **Protection:** the ruleset `redesign/0.12` asks for a PR and the same green checks as `main`, on a branch that is up to date, with no bypass. It allows squash for the blocks and a merge commit for `main`, which also arrives through a PR.
- **CI and previews:** both also run on every push to `redesign/0.12`. Take the branch out of `ci.yml` and `preview.yml` in the final merge to `main`.
- **Old code:** a core may live next to the code it replaces. Its integration moves every use and deletes the old code in the same PR. No alias stays.

### Shared files

Only the coordinator edits these. A lane describes in its PR the change that it needs.

| File                                                                                      | How it is integrated                                                                                           |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `tooling/policies/registry.json`, `package.json`, `src/index.ts` and other public barrels | By hand, one PR at a time                                                                                      |
| `bun.lock`                                                                                | Regenerated with `bun install`                                                                                 |
| `packages/*/etc/*.api.md`                                                                 | Regenerated with `bun run propose:api -- <new directory>` and approved by the maintainer, never merged by hand |
| `examples/go-checkout`, `website/content/docs/tinfra/reference/api.md`, both README files | By hand, with the block that changes them                                                                      |
| `plan.md`, `public-inventory.md`, this file                                               | After each merge                                                                                               |

Each PR that changes a package adds its own changeset, so they do not conflict.

## Acceptance

**Every PR:** the focused tests of the block, `bun run verify:fast`, the full CI and a review of the real diff by the coordinator. If entries, the CLI, generated imports or declarations change, also `bun run check:api` and `bun run test:distribution`. `bun run test:external` runs only where it is authorized. The PR lists real commands, results and what was not tested.

| Block  | Accepted when                                                                                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1A, 1B | No public type reaches `effect`, installed consumers compile and the inventory gate fails with a name left behind                     |
| 1C     | The type tests of the seven contracts pass and `protocols/checks` can be registered without a protocol, browser or runner in its list |
| 2      | Acquisition, cancellation and cleanup pass with real Docker and PostgreSQL                                                            |
| 3      | Two workers of each runner share only infrastructure, and an adapter outside the repository passes `conformance.runner`               |
| 4K, 4I | One final configuration generates, checks and tests without being rewritten                                                           |
| 5      | Node and Bun give the same verdict in every tested status, including a reply over 4 MiB                                               |
| 6K, 6F | The core passes with fake protocols and runners, and a pair whose fault cannot be attributed ends `incomplete`                        |
| 6T, 6I | The same test passes in the four process and container combinations, with overlapping faults and a clean control                      |
| 7K, 7I | It finds the known defects and does not fail the protected versions                                                                   |
| 8K, 8I | PostgreSQL, MySQL and MongoDB pass with real servers                                                                                  |
| 9K, 9I | Redis, Valkey and Dragonfly pass with real servers                                                                                    |
| 10, 11 | They pass in real browsers and never present an exchange that was not observed                                                        |
| R1–R4  | Trial projects move from 0.11 to 0.12 with only the guide, and no inventory name is pending                                           |

**Every wave**, on the last commit of the shared branch:

1. `bun run verify:fast` and `bun run test:distribution`.
2. The joint tests with installed packages: `tinfra`, `@tinfra/cli`, `@tinfra/kit` and `@tinfra/workspaces` of the same preview, in the trial projects and the website demos. Run `bun run test:preview` from a clean worktree of that commit: it compares every installed file with its build and prints the CLI that ran. A preview has the version that npm already has, so the version proves nothing.
3. A report for the maintainer: merged PRs, results, contract changes, what was not tested and proposed values. Then stop.

If the joint tests fail, the wave stays open.

## Values to approve on the way

| Value                         | Before   |
| ----------------------------- | -------- |
| Capture limits of the browser | Block 11 |

They are measured first and proposed with the figures. The other open points are in [plan.md](plan.md#q06--approved-release-plan).

**Approved for wave 2 on 2026-12-31.** These measurements are of the existing clients and local services, not acceptance tests of the new code.

- **Cleanup:** 10,000 ms of grace per process or container and 60,000 ms for the whole release. With data to flush, the slowest cooperative stop and removal took 3.04 s. A chain of five with three ignoring SIGTERM took up to 31.04 s idle and 31.4 s under load, beyond the old 30 s deadline. Releasing ten independent Redis instances four at a time took a median of 646 ms instead of 2,034 ms in series (five trials each). A process that exits early does not pay for the rest of the grace period.
- **Exploration:** 500 scenarios, 5,000 injections and 120,000 ms per check. Two serial orders sampled twice and 100 pairs need 104 scenarios. At ten matching calls per submission, an `always()` fault could act 2,080 times. The Go checkout with 100 variations took 17.1 s idle and 106.7 s under load. A slower case with ten 200 ms calls took 124.7 s: without a violation, running out of time means `incomplete`. These limits neither set nor extend the test runner's timeout.

## Release

1. With wave 5 accepted, one squash PR takes `redesign/0.12` to `main`.
2. Another PR syncs these deltas into the canonical specs and archives this change. It also removes the proposal wording, such as the purpose of `behavior-checks`. The `test-sweeps` spec is retired: `check.sweep` replaces it.
3. The version PR and the publication of 0.12.0 follow. A merge without a new version publishes nothing to npm.

Each step needs its own authorization. Nothing of the redesign enters `main` before step 1, because an unfinished part would go out with the next 0.11.x.

## Progress

**Current state: wave 4 is in progress, authorized on 2027-01-02. Stop before wave 5.** Wave 2.6 closed on `24133feb`. The maintainer waived its last independent macOS check: that commit was not verified on macOS. Wave 2.5 closed on `6846a415`; [#318](https://github.com/tinfra-dev/tinfra/pull/318) records the joint run and [passing gate](https://github.com/tinfra-dev/tinfra/actions/runs/52989602880/job/164071100430). Wave 2 closed on `878a858d` in [#314](https://github.com/tinfra-dev/tinfra/pull/314).

States: `pending`, `in progress`, `in review`, `merged`, `stopped`. The coordinator updates this table with each merge, in the shared branch.

| Wave | Block                                      | State       | PR                                                                                                           | Notes                                                     |
| ---- | ------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| 0    | Sync of two canonical requirements         | merged      | [#291](https://github.com/tinfra-dev/tinfra/pull/291)                                                        |                                                           |
| 0    | Overlapping requirements and this plan     | merged      | [#284](https://github.com/tinfra-dev/tinfra/pull/284)                                                        |                                                           |
| 0    | Branch `redesign/0.12`                     | merged      |                                                                                                              | Created at `8e535608`                                     |
| 1    | Protection, CI and previews of the branch  | merged      | [#292](https://github.com/tinfra-dev/tinfra/pull/292)                                                        | Ruleset active                                            |
| 1    | 1A                                         | merged      | [#293](https://github.com/tinfra-dev/tinfra/pull/293)                                                        | `5a668d2f`                                                |
| 1    | 1B                                         | merged      | [#294](https://github.com/tinfra-dev/tinfra/pull/294)                                                        | API reports approved by the maintainer                    |
| 1    | 1C                                         | merged      | [#295](https://github.com/tinfra-dev/tinfra/pull/295)                                                        | No public change                                          |
| 2    | 4K HTTP client and TypeSpec                | merged      | [#297](https://github.com/tinfra-dev/tinfra/pull/297)                                                        | `1bd112e8`; transport tracked separately                  |
| 2    | 4K transport                               | merged      | [#298](https://github.com/tinfra-dev/tinfra/pull/298)                                                        | `51174315`; status survives a lost body                   |
| 2    | 8K rows, SQL and documents                 | merged      | [#299](https://github.com/tinfra-dev/tinfra/pull/299)                                                        | `e5a8e852`; no public entry change                        |
| 2    | 1E shared errors                           | merged      | [#301](https://github.com/tinfra-dev/tinfra/pull/301)                                                        | `f899a02b`; seven API reports approved                    |
| 2    | 6K checks                                  | merged      | [#304](https://github.com/tinfra-dev/tinfra/pull/304)                                                        | `8192a54e`; no public entry change                        |
| 2    | 9K stores                                  | merged      | [#305](https://github.com/tinfra-dev/tinfra/pull/305)                                                        | `d92d5fb4`; five API reports approved                     |
| 2    | 2A cleanup                                 | merged      | [#306](https://github.com/tinfra-dev/tinfra/pull/306)                                                        | `68d37260`; six API reports approved                      |
| 2    | 2B graceful stop                           | merged      | [#307](https://github.com/tinfra-dev/tinfra/pull/307)                                                        | `469e21bd`; five API reports approved                     |
| 2    | 2C1 incremental acquisition                | merged      | [#308](https://github.com/tinfra-dev/tinfra/pull/308)                                                        | `f2fd4d67`; shared request and rollback                   |
| 2    | 2C2 scripts, manual scopes, local views    | merged      | [#309](https://github.com/tinfra-dev/tinfra/pull/309)                                                        | `bca91724`; start, run and open                           |
| 2    | 2C3a listeners, mounts and Kit v2          | merged      | [#310](https://github.com/tinfra-dev/tinfra/pull/310)                                                        | `08efe2ea`; five API reports approved                     |
| 2    | 2C3b typed clients and overrides           | merged      | [#311](https://github.com/tinfra-dev/tinfra/pull/311)                                                        | `b405095f`; four API reports approved                     |
| 2    | 2D1 database preparation                   | merged      | [#312](https://github.com/tinfra-dev/tinfra/pull/312)                                                        | `94cbc353`; four API reports approved                     |
| 2    | 2D2 readiness and startup deadlines        | merged      | [#313](https://github.com/tinfra-dev/tinfra/pull/313)                                                        | `f64e827d`; six API reports approved                      |
| 2.6  | Document follow-ups                        | merged      | [#324](https://github.com/tinfra-dev/tinfra/pull/324), [#325](https://github.com/tinfra-dev/tinfra/pull/325) | `24133feb`; last macOS check waived                       |
| 3    | 3 selection                                | merged      | [#331](https://github.com/tinfra-dev/tinfra/pull/331)                                                        | `9bfb70a4`; callback, `needs` and `get`                   |
| 3    | 4I generated contracts                     | merged      | [#332](https://github.com/tinfra-dev/tinfra/pull/332)                                                        | `22b1cac4`; `http.bindGenerated`                          |
| 3    | 6F network faults                          | merged      | [#333](https://github.com/tinfra-dev/tinfra/pull/333)                                                        | `3f182dcb`; `http.faults`                                 |
| 3    | 3 conformance and reach                    | merged      | [#334](https://github.com/tinfra-dev/tinfra/pull/334)                                                        | `c7355bb1`; `conformance.runner`                          |
| 3    | 4I view and sources                        | merged      | [#335](https://github.com/tinfra-dev/tinfra/pull/335)                                                        | `d1a2f31c`; `conformance.source`                          |
| 3    | 7K pairs                                   | merged      | [#336](https://github.com/tinfra-dev/tinfra/pull/336)                                                        | `95a655c6`; internal, no public entry                     |
| 3    | 3 client views                             | merged      | [#337](https://github.com/tinfra-dev/tinfra/pull/337)                                                        | `d4683bdf`; `scoped`                                      |
| 3    | 5 gRPC                                     | merged      | [#338](https://github.com/tinfra-dev/tinfra/pull/338)                                                        | `bfabe5dc`; clients from descriptors                      |
| 3    | 8I data and 9I key-value                   | merged      | [#339](https://github.com/tinfra-dev/tinfra/pull/339)                                                        | `13bf1712`; default clients                               |
| 3    | 3 test limit                               | merged      | [#340](https://github.com/tinfra-dev/tinfra/pull/340)                                                        | `e0b5e8c7`; 60 seconds by default                         |
| 3    | 10 web                                     | merged      | [#341](https://github.com/tinfra-dev/tinfra/pull/341)                                                        | `47073e79`; `web.bind`                                    |
| 3    | Missing evidence                           | merged      | this PR                                                                                                      | Tests, records and the alias check                        |
| 4    | 45X guides and the gRPC example            | merged      | [#344](https://github.com/tinfra-dev/tinfra/pull/344)                                                        | `bc6b7084`                                                |
| 4    | 6I `tinfra/checks`                         | merged      | [#345](https://github.com/tinfra-dev/tinfra/pull/345)                                                        | `ff244a52`; `net.survives` and the Vitest `sweep` retired |
| 4    | 6T four topologies                         | merged      | [#346](https://github.com/tinfra-dev/tinfra/pull/346)                                                        | `1e08fe2a`                                                |
| 4    | 7I `check.concurrency`                     | merged      | [#348](https://github.com/tinfra-dev/tinfra/pull/348)                                                        | `atOnce` retired                                          |
| 4    | 6D exit codes and causes                   | in review   | [#349](https://github.com/tinfra-dev/tinfra/pull/349)                                                        |                                                           |
| 4    | 11 `page.observe`                          | in review   | [#347](https://github.com/tinfra-dev/tinfra/pull/347)                                                        |                                                           |
| 4    | 6T four process and container combinations | in review   |                                                                                                              |                                                           |
| 4    | 7I `check.concurrency`                     | in progress |                                                                                                              | Replaces `atOnce`                                         |
| 4    | 11 `page.observe`                          | in progress |                                                                                                              |                                                           |
| 4    | 6D diagnostics and exit codes              | in progress |                                                                                                              | Rest of 6.6                                               |
| 5    | R1, R2, R3, R4, release                    | pending     |                                                                                                              |                                                           |

### Wave 2.5 — Stabilization

Investigate the twelve reports independently on `878a858d`, against the approved requirements and the preceding behavior in `e89a3bcd`. A report is not evidence. Record the failing example before correcting a confirmed defect, then the passing regression. Distinguish an inherited defect from a regression, an unsupported claim and work that belongs to a later integration. Approval of this wave does not authorize a public contract, report, dependency or architectural change.

| Branch under `redesign/` | Review cases | Responsibility                                                     |
| ------------------------ | ------------ | ------------------------------------------------------------------ |
| `stabilize-checks`       | A1–A3        | Response classification, discovery coverage and verdict precedence |
| `stabilize-lifecycle`    | B4, B5, B7   | Shared rollback, test clients and migration process groups         |
| `stabilize-contracts`    | C8, C9       | Selection inference and public Effect boundaries                   |
| `stabilize-data`         | B6, D10–D12  | Key-value connections, document stability and manifest validation  |

B6 and D12 share a connection acquisition path and ship together. The four PRs target `redesign/0.12` and merge one at a time. The table records the failures reproduced before the fixes and the passing regressions on their branches.

| Case | Diagnosis against `e89a3bcd`                      | Reproduction and checked correction                                                                                                                                                                                  | PR                                                   |
| ---- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| A1   | Regression                                        | Two `atOnce` runs passed after seven 500s each. Read the getter before draining. They now fail after four and two responses respectively, as on main. Also covered `survives`.                                       | [315](https://github.com/tinfra-dev/tinfra/pull/315) |
| A2   | New, private engine                               | Discovery with both `found` and `uncovered` passed. Run the found faults but keep incomplete coverage. No current adapter was shown to emit that pair.                                                               | [315](https://github.com/tinfra-dev/tinfra/pull/315) |
| A3   | New, private engine                               | A later timeout hid a 500. Judge settled submissions on interruption in either order, during reads, retries and release. A violation stays failed; an explained 502 is not proof.                                    | [315](https://github.com/tinfra-dev/tinfra/pull/315) |
| B4   | New on-demand rollback                            | Both release orders exposed premature shared cleanup or mixed causes. Wait for dependents already releasing and keep failures local to the request.                                                                  | [316](https://github.com/tinfra-dev/tinfra/pull/316) |
| B5   | Inherited acquisition gap, new session close path | Closing during `session.test` lost a late client. Register ownership before starting the factory, wait within the shared deadline, release once and do not duplicate a factory error.                                | [316](https://github.com/tinfra-dev/tinfra/pull/316) |
| B6   | Inherited                                         | Parent disposal could hang or return a closed child. Cancel pending connections and selection. Real Redis also blocked on `QUIT` behind a stalled `SELECT` or `GET`; disconnect and wait for socket closure instead. | [317](https://github.com/tinfra-dev/tinfra/pull/317) |
| B7   | New path, injected on Linux                       | A transient probe `EPERM` became a cleanup failure. Recheck within the existing deadline, preserving persistent refusal and real signal errors. Native macOS occurrence not verified.                                | [316](https://github.com/tinfra-dev/tinfra/pull/316) |
| C8   | Inherited, extended to the new `run` callback     | Thirteen invalid accesses compiled. Require only guaranteed keys, retain correlation and exact literals, and export `Requested` to avoid TS2883 for installed consumers.                                             | [318](https://github.com/tinfra-dev/tinfra/pull/318) |
| C9   | New declaration gate                              | An external type hid Effect. Follow reachable declarations through dependencies and namespace cycles without flagging unrelated types. No leak found in the actual entries.                                          | [318](https://github.com/tinfra-dev/tinfra/pull/318) |
| D10  | New stability check                               | MongoDB 7 stored 3 and returned 4 for input 1. Comparing snapshots around validation now rejects the insert with zero writes. A non-copyable schema output also fails before writing.                                | [317](https://github.com/tinfra-dev/tinfra/pull/317) |
| D11  | New mismatch                                      | Three of fourteen v2 readiness paths disagreed with the runtime. Reject backslashes anywhere; test both validators on the same inputs.                                                                               | [317](https://github.com/tinfra-dev/tinfra/pull/317) |
| D12  | Regression                                        | Disposal hid the failed `SELECT`. Combine both failures with the selection error first, also preserving a cancellation that preceded a late rejection.                                                               | [317](https://github.com/tinfra-dev/tinfra/pull/317) |

The maintainer approved the correlated selection, the importable `Requested` type, the `index` and `project` reports and the snapshot boundary for schema-checked documents. No new dependencies, runtime exports, module edges or policy exceptions. The snapshot does not test private class state. Two separate pre-existing observations are not fixed here: an unacknowledged `SUBSCRIBE` can retain its connection, and MongoDB may read back `Buffer` as `Binary` after a successful write.

**Closing gate:** [#318](https://github.com/tinfra-dev/tinfra/pull/318) records the exact shared merge commit, its CI and the joint `verify:fast`, `test:distribution` and `test:preview` results. A failed gate keeps wave 2.5 open. Stop here even on success. Wave 3 needs separate authorization.

### Wave 2.6 — Stabilization

Reproduce each failure on `6846a415` before correcting it. Each branch has an independent PR against `redesign/0.12`. Use the same sequential merges and joint installed-package gate as above. Report unrelated observations separately, without expanding this wave.

- `redesign/26-redis`: close unconfirmed channel and pattern subscriptions. Compare with `GET` and check Redis, Valkey and Dragonfly.
- `redesign/26-bson`: check document compatibility with BSON before insertion. Cover binary subtypes and the actual MongoDB round trip.
- `redesign/26-migration`: revisit B7 with a group that accepts `SIGTERM` but refuses both the probe and `SIGKILL`. Keep the original deadline and distinguish injected evidence from a native macOS run.

**First integration.** [#321](https://github.com/tinfra-dev/tinfra/pull/321) records `6c11da78`, installed-package checks, previews and CI. The next wave needs separate approval.

- [#319](https://github.com/tinfra-dev/tinfra/pull/319): six failures before the fix, 21 migration tests passing under Bun and Node on Linux. An accepted termination followed by two permission errors is not proof of a stopped group. Keep the cancellation and the time limit. With no time left report an unconfirmed stop with the permission error as cause. The signal sequence was injected; the native macOS arm64 run with Bun 1.5.0 is still required.
- [#320](https://github.com/tinfra-dev/tinfra/pull/320): seven failures before the fix, 12 socket tests passing. The connection owns each subscriber from before connection through release, even during handover. All seven proxy cases on each of Redis, Valkey and Dragonfly ended with no connections or listeners left.
- [#321](https://github.com/tinfra-dev/tinfra/pull/321): eleven failing codec cases in memory and four on MongoDB across both clients before the fix. All 186 focused Bun tests passed. The approved optional `prepare` operation gives the published client an independent read view and the exact document to write with the same identity. A schema-checked MongoDB insert returns the validated view after confirmation. No global `promoteBuffers`: that would erase binary subtypes and UUIDs. Keep each client's existing treatment of `undefined`.

**Outside this wave.** Schema compatibility does not guarantee lossless BSON conversion. A permissive schema may admit an overflowing integer, an invalid date, a dropped symbol or a set converted to an empty object. A server may replace a top-level zero timestamp. Non-deterministic getters, validators and `toBSON` methods can also disagree between calls. These cases are not a promise of round-trip equality or an authorization to change serialization.

**Independent macOS review of `6c11da78`.** Redis, Valkey and Dragonfly: 27/27 cases, 54/54 connections released and no residual subscriptions. Do not reopen #320. The first five zero-budget migration runs passed, but 21 of 50 further runs failed. In 22 of 50 instrumented runs the probe succeeded before the refused kill. A separate 40 ms run accepted a first confirmation after 81 ms.

Continue wave 2.6 in two independent PRs against `redesign/0.12`, grouped by shared implementation. Reproduce each failure before fixing it. Run the same review and installed-package gates, then wait for a new independent macOS arm64 run on the integrated commit. Docker host networking and late log reads are outside this review.

- `redesign/26-signals`: cover both probe outcomes before a refused escalation and reject confirmations outside the cleanup budget. Preserve the cancellation, the permission error and the existing immediate refusal when a successful probe precedes a denied kill with time left.
- `redesign/26-documents`: protect identity through validation, reproduce MongoDB field order, reject unstable prepared writes without mutating caller data and strengthen driver conformance and type tests. Preserve the published client's identity normalization and the internal client's exact comparisons.

**Second integration, still in review.** [#322](https://github.com/tinfra-dev/tinfra/pull/322) merged as `b41f7e33`. The installed clients on Node and Bun with MongoDB 7.0.50 previously stored `42`, returned `"42"` and missed on lookup. Both now reject the altered identity without a write. The same check rejected unstable counters and an incompatible field order, left the input untouched and accepted a stable control. A schema can omit `_id` from its published output without losing an explicit identity in storage. The published scalar filter still cannot disambiguate a hexadecimal string from its matching `ObjectId` or filter a UUID. The typed internal client keeps exact identities and, unlike the published prepared path, passes original values to validators. Code that changes private state or data reached through accessors is not isolated.

The signals follow-up reproduced the deadline bug on Linux with a 40 ms budget, a child exiting after 57 ms and a delayed observation at 86 ms. The result changed from success to an unconfirmed stop. Both probe outcomes before `EPERM` are covered by injection. The 35 signal and migration tests passed under Bun and Node, and 50 repetitions passed under Bun. Linux does not establish how often macOS refuses the signal. Preserve the final commit, joint checks and native verification instructions in the signals PR; do not mark this wave closed on CI results alone.

**Independent macOS review of `14ae35b3`.** The second review confirmed both process-group fixes and BSON identity preservation. Keep Redis closed. The maintainer authorized sequential squash merges into `redesign/0.12` for the three document counterexamples. Wave 2.6 stays open pending another independent macOS check. No release or move to wave 3.

- [#324](https://github.com/tinfra-dev/tinfra/pull/324) merged as `1dcbc8c1`. Prepared inserts isolate shared bytes. The internal collection captures getter values before and after validation. In the review probe, 64 views over 64 KiB retained one backing buffer per snapshot rather than 64.
- [#325](https://github.com/tinfra-dev/tinfra/pull/325) builds on `1dcbc8c1`. Check decoded output and embedded field order before writing. Compare two snapshots so a stable `Map` subclass, boxed number or `RegExp` is not rejected for a difference introduced by copying. Check the original identity and the schema result separately.
- The combined local rehearsal on `14ae35b3` passed the installed-consumer checks and all ten example projects plus `create demo` with local tarballs. Record the final shared commit, CI and the published-preview proof on #325. Repeat independent macOS verification on that commit before closing 2.6.

**Third review evidence.** On `14ae35b3`, the internal collection stored `1` and returned `2` when only the decoded binary value triggered the counter. The published client already refused it. Both installed runtimes exposed a caller byte changing from `7` to `8` after rejection. With MongoDB 7.0.50 an equality query using the returned embedded document found zero rows; using the stored order found one. The new tests cover stable conversions and consistent sorting too. A snapshot of shared memory must own its bytes: `structuredClone` alone does not provide that isolation.

**Follow-up in `redesign/26-stability`.** With and without a codec, the internal collection let the second validation change the order of a `Map` or class instance. On MongoDB 7.0.50, filtering by `{ a, b }` then matched zero documents and `{ b, a }` matched one. The check now follows `Map` iteration order and instances' own enumerable string keys within subdocuments. Twelve unit cases and two MongoDB cases failed before the fix and pass after it. Stable transformations remain valid. Node and Bun confirmed that the prepared copy protects the caller's bytes but need not preserve shared storage between distinct buffer objects or let a buffer grow.

**Review of #325.** For two distinct object keys with equal fields, Node's unordered map comparison accepted an entry reversal and Bun's rejected an unchanged copy. Compare keys and values at the same position using the same iterator on both sides. A driver without a codec now accepts the stable pair and a direct map cycle on both runtimes, and rejects swapped values. This does not extend the values BSON can encode.

### Lane records

At the end of each block, its lane leaves here what the next one needs: decisions, traps found, tests that prove the behavior and pending work.

**1A, gates.** A phase is closed by adding its number to `finishedPhases` in `tooling/policies/public-inventory.json`; from then on, a name of that phase left in its old place fails `check:api`. Hiding a type can break a project that writes its own declarations: the consumer proof decides, not the size of the list. It added 77 types: 62 that the first list hid, 4 that it made private and 11 that 0.11.0 did not export. [public-inventory.md](public-inventory.md) says which ones users write (20) and which only inference needs (57). The proof accepts no error, and a result typed `never` or `any` fails it, because it proves nothing.

**1B, entries.** Groups must be namespaces, a form the maintainer approved: an object literal gives TS2883 in projects with `declaration: true`. Each built entry references the declarations of the others, or TypeScript cannot name a type that lives in another entry. `create demo` installs the released version from npm, so `test:preview` makes it use the packages under test. Pending: `tinfra` still loads `effect` and `ajv` until phase 4 moves the last HTTP functions out of it.

**1C, contracts.** Block 6K registers `effectExecution` in `protocols/checks` and replaces the two copies of `answerOf` (`at-once/perform.ts` and `network/attempt.ts`). Blocks 4K, 5, 6F and 11 add `protocols/checks` to their module lists. Block 5 records who ended a gRPC call. `Outcome` carries no trailers and `Diagnostic` no message: blocks 3 and 6 confirm it. A fault that cannot be tied to one of several concurrent submissions is `'unproven'`.

For C4, `typetest/protocols/checks/runner.test-d.ts` is an external runner in public names: one host serializes `Host.outputs` and two workers attach with it. It adds no internal type, because blocks 6 and 7 read only the signal of the test and `Budget`. Block 3 closes what today's port cannot express, and changes that type test: the replacement of `outputs()`, which must let a worker ask for names and await the answer (the inventory removes `SessionOutputs` in phase 3 and no document writes the new signature); the versioned, authenticated request and reply of `local-projects`; `project.runtime`; and direct mode for a test with `needs`, which fails today with `missing_resource` (R1). No test in CI attaches two worker processes to one host: tasks 3.3 and 3.5 add it.

**8K, rows, SQL and documents.** PostgreSQL and MySQL run one parameterized statement per call. Only a driver that checks named rows gets that result type. MySQL refuses an insert before writing if it could not identify the row it would need to return. MongoDB tests distinguish a generated ID from a string with the same spelling. A connector that ignores cancellation must still close once; cancelling during validation cannot turn into a successful read. Real PostgreSQL, MySQL and MongoDB, independent drivers and type tests passed. Block 8I still has to connect the new clients, exercise the private copy and validate generation from installed packages.

**4K, clients and TypeSpec.** A `.tsp` entry needs an explicit `typespec` source. The adapter runs the compiler on every check and generation; the default timeout stopped a hung compiler at 60.1 s. The HTTP client distinguishes a confirmed transport failure from a response that lost its body. The latter keeps the observed status. The tests cover real refused, lost, stalled and interrupted responses on Bun and Node, invalid JSON with a valid key, and a schema that finishes after the deadline without issuing a request. DNS codes were injected. Bindings, generated consumers and application-level fault campaigns still require 4I and 6I.

**1E, errors.** The seven reports change no exported names. The adapters report only reorders declarations. `TinfraError.is` narrows to the base, and the guard on each class narrows to its own data across installed copies. The C3 transport error keeps the known `phase` for P08 without changing `Outcome`. Do not infer the result of a write from a lost connection. `TinfraError.diagnose` is the separate, bounded projection of phase 6, not a way to re-create a local exception.

**6K, checks.** `atOnce` and `net.survives` now agree on a thrown HTTP response and a transport error from a typed client. They keep their rule for a bare `TypeError`. The new engine needs evidence from the adapter before it treats a failure as a transport failure. A fault that takes too long to release leaves a cleanup failure, even if it blocked the event loop long enough to answer before the timer fired. Tests use controlled faults. The installed entry, real protocol adapters and fault campaigns still require integration.

**9K, key-value clients.** Redis, Valkey and Dragonfly use the same driver. `ttlMs` and `ttl()` use milliseconds. A message that arrived late stays queued. Cancelling during asynchronous validation leaves the same message for the next reader, even if the cancellation reason was a validation error from another subscription. A lost connection fails after any messages already received. The installed consumer exports the inferred delivery without naming an internal type. Block 9I connects the store's capabilities and the lifetime signal to the binding, including private scopes and borrowed replacements.

**2A, cleanup.** `tinfra.configure({ cleanupTimeoutMs })` derives a project. Its deadline covers the whole cleanup, including rollback, not each release. Checks and resources use the same duration rules and default. `project.test` gives the runner's file hook an extra five seconds to report failures; the timeout of a test body is independent. A failed operation stays first when releasing what it opened fails too. Equal thrown values from different operations do not cancel each other out.

**2B, stop.** A process or container gets 10,000 ms to stop, or less if cleanup runs out of time. `stopTimeoutMs: 0` forces removal immediately. Only the engine adapter translates a positive grace to whole seconds, rounding up. A cancelled release must still force removal and confirm it. A conflict with automatic removal is not confirmation. A survival report exposes `durationMs`; the text still uses seconds. The maintainer approved the storage declaration for 2D: the resource author can clarify unknown provenance, never override known retention or borrowing.

### Measurements

0.11.0 from npm against the packages of `79ae9ea3`, the last commit of wave 1, Node 26.15.0 and Bun 1.5.0, one Linux machine with no other load. Medians in fresh processes, installed with npm; pnpm and Bun installs give the same numbers within 4%. `vitest` and `@typespec/*` were not installed.

| Measure                                                     | 0.11.0            | Wave 1            |
| ----------------------------------------------------------- | ----------------- | ----------------- |
| Import `tinfra`, Node / Bun                                 | 116 / 96 ms       | 96 / 62 ms        |
| Import a config with four entries, Node / Bun               | 116 / 96 ms       | 105 / 82 ms       |
| Import the lightest new entry, `tinfra/engines`, Node / Bun |                   | 76 / 47 ms        |
| Start a service, call it and stop, Node / Bun               | 222 / 166 ms      | 204 / 150 ms      |
| `tsc` on a config with a database and a typed client        | 0.59 s, 911 files | 0.59 s, 940 files |

### Log

| Date       | What happened                                                                                                                                                                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-12-30 | Design and parallel plan approved. Wave 0 authorized, and nothing else                                                                                                                                                                           |
| 2026-12-30 | Wave 0 finished: #291 and #284 merged, `redesign/0.12` created                                                                                                                                                                                   |
| 2026-12-30 | Wave 1 authorized, with the three requests listed in the approved rules                                                                                                                                                                          |
| 2026-12-30 | #292 merged: CI, previews and `test:preview` for the shared branch                                                                                                                                                                               |
| 2026-12-30 | 1A, 1B and 1C written. `test:preview` passes with the packages of 1B. The public API waits for approval                                                                                                                                          |
| 2026-12-30 | The maintainer approved the public API, its reports and the internal contracts, with three conditions: the count of added types, no accepted errors in the consumer proof, and a runner with a host and several workers in C4. The three are met |
| 2026-12-30 | #293 and #294 merged with the full CI                                                                                                                                                                                                            |
| 2026-12-31 | #295 merged. On `79ae9ea3`, the full CI, `test:distribution` and `test:preview` pass, and every installed file equals its build. Wave 1 finished                                                                                                 |
| 2026-12-31 | Wave 2 authorized. #297 merged with the approved TypeSpec reports. The maintainer approved the measured limits, the shared error family and module layout, its seven API reports, and `tinfra.configure` for project settings.                   |
| 2026-12-31 | #298 merged at `51174315`. The HTTP client distinguishes transport failure before a response from an interrupted body after a status was received.                                                                                               |

**8K, 2026-12-31.** #299 merged after 292 focused tests, `verify:fast`, `test:distribution` and the full CI. Lane D can start 9K. Block 8I still has to verify the generated consumers and private copies.

**1E, 2026-12-31.** #301 merged at `f899a02b` after 498 focused tests, `verify:fast`, `test:distribution`, `verify:docs` and the full CI. The environment can now use the shared error family. At the next scheduled sync from `main`, keep `redesign/0.12` in the CI push triggers and check the new paths against the planner from #300 and the reuse rules from #302.

**6K and 9K, 2026-12-31.** #304 merged after 349 focused tests in Bun and 152 in Node, `verify:fast`, `test:distribution`, `verify:docs` and CI. The maintainer approved the five 9K reports and the signal and disposal bridge for subscribers. The sync at the end of this wave includes #300, #302 and #303 from `main`. It does not merge the redesign into `main` or authorize wave 3.

**9K, 2026-12-31.** #305 merged after 345 focused tests, `verify:fast`, `test:distribution`, the cache and Compose examples, `verify:docs` and CI. Redis, Valkey and Dragonfly reported 59,999, 60,000 and 60,000 ms on the first read of a 60,000 ms key. The shared CI and package preview passed on `d92d5fb4`.

**2A, 2026-12-31.** #306 merged after 857 focused tests, `verify:fast`, `test:distribution`, the Bun and Node examples, `verify:docs` and CI. A Node process with nothing else keeping it alive reported a stalled release after 121 ms for a 120 ms deadline. Node, Bun and Vitest each named the stalled value rather than cutting off the file hook.

**2B, 2026-12-31.** #307 merged after 843 focused tests, `verify:fast`, `test:distribution`, the containers and Compose examples, `verify:docs` and CI. The Docker CLI, Engine API and Testcontainers all removed a container that ignored termination and its anonymous volume, including with a 650 ms cleanup deadline and a 20,000 ms grace. A local process that ignored termination stopped after 10,033 ms with defaults and 451 ms with a 450 ms deadline.

**2C1, 2026-12-31.** #308 merged after 283 focused tests in Bun and 276 in Node, `verify:fast`, `test:distribution` and CI. Nine simultaneous requests started no more than four HTTP services at a time. Both SIGINT and SIGTERM released the dependent before its dependency. Two requests for a failed one-shot job ran the command only once. The maintainer approved a local lease view for any provider, with only declared strings crossing the process boundary.

**2C2, 2026-12-31.** The maintainer approved the four generated API reports for `tinfra`, `tinfra/adapters`, `tinfra/resources` and `tinfra/project`, and a limited signal bridge at the script and child-opening boundaries. Effect still owns release. A consumer declaring `export const started = await project.start(...)` needs to name neither `Get` nor `Names`. A network declaration no longer opens a socket; only its local view can control the proxy.

#309 passed 897 focused tests in Bun and 381 in Node, `verify:fast` (2,560 passed, one skipped), `test:distribution`, `verify:docs`, the Compose, Go checkout, Bun and node:test examples, and CI. A PostgreSQL connection read `42` inside a script and was unreachable after disposal. SIGINT and SIGTERM released the application before its dependency.

**2C3a, 2026-12-31.** The maintainer approved the five generated reports for `tinfra`, `tinfra/adapters`, `tinfra/engines`, `tinfra/project` and `tinfra/resources`, including Kit manifest version 2. Docker CLI, the Engine API and Testcontainers each served two HTTP addresses, an alias of one listener, two read-only mounts from one file, an anonymous volume and a PostgreSQL database on container port 5433. The sockets closed with the session. A confirmed v1 probe did not start its command or create a file.

#310 passed `verify:fast` (2,628 passed, one skipped), `test:distribution`, `verify:docs`, 530 portable tests on Node, 15 live browser tests, the containers, Compose and Go checkout examples and CI. The Nestlet example was type-checked but not run without the guest inputs.

**2C3b, 2026-12-31.** The maintainer approved the four generated reports for `tinfra`, `tinfra/adapters`, `tinfra/project` and `tinfra/resources` (fingerprint `c59960c5c98375b5`). No new importable names. The installed package emitted portable project declarations in both resolution modes. In the editor, HTTP completed `admin` and `url`, gRPC only `inventory`, for a primary or named client as applicable. A client asking for a specific protocol requires explicit metadata, including on an external replacement. CI and Preview packages passed on `08efe2ea`.

**2D1, 2026-12-31.** The maintainer approved the four reports for `tinfra`, `tinfra/resources`, `tinfra/adapters` and `tinfra/project`, including the portable revision (`061af78010fd82d6`) that writes the migration union directly instead of requiring a private type. The command belongs to preparation, never to introspection or a second job. A writable host mount removes the assumption that a new container means new data. The maintainer approved forwarding interrupts to the migration's process group, with Effect retaining ownership of its lifetime. The separate startup deadline signal for promise-based providers was also approved for 2D2.

**2D2, 2026-12-31.** The maintainer approved the six reports for `tinfra`, `tinfra/adapters`, `tinfra/engines`, `tinfra/project`, `tinfra/resources` and `@tinfra/workspaces` (`e4d5aa2066e476c9`). No new importable names. NATS met its log and HTTP checks on the CLI, API and Testcontainers. All three engines released a container on cancellation and rejected an unavailable health check inside `any`. Kit v2 wrote and rechecked the same TCP and HTTP group without rewriting the configuration. The workspace and service resource boundaries use the shared errors under C7.

**Wave 2 integration, 2026-12-31.** #311, #312 and #313 each passed CI, distribution and the fast checks. The final environment block passed 1,013 focused checks and 2,816 fast checks, with one skip in each run. The installed declaration checks passed for all 13 consumers. The local component rehearsal, Compose and container examples passed. The closing sync brings in #300, #302 and #303 through `e89a3bcd` with both push branches, the planner in shadow mode and no change to the required checks. Phase 2 now enforces the public inventory. The later integration blocks of phases 4, 6, 8 and 9 are still pending.

**Wave 2.6 closed and wave 3 authorized, 2027-01-01.** #324 and #325 merged, the second as `24133feb`. CI, previews, distribution and the ten example projects passed on that commit, on Linux. [The evidence and the macOS steps](https://github.com/tinfra-dev/tinfra/pull/325#issuecomment-8265507886) stay on #325. The maintainer decided not to run the last macOS check and authorized all of wave 3. `main` has no commits that the shared branch lacks, so this wave starts without a sync.

**Block 3, connection of the host, approved 2027-01-01.** `Runner.connection()` replaces `outputs()`, `Host.connection` replaces `Host.outputs` and `StartOptions.connection` replaces `outputs`. `project.runtime.host(names, { preload })` starts only what `preload` lists, and `names` is what workers may ask for. The type `SessionOutputs` is gone. `conformance.runner` checks an adapter over real test files, approved on the same date with its types `RunnerConformanceCheck` and `RunnerConformanceOptions`. Bun passes its original environment to child processes even after a variable is deleted, so `bun test` receives the connection in a file of a private temporary folder that the run removes.

**Block 3, selection in tests, approved 2027-01-01.** A test acquires what its callback destructures, what `needs` lists or what `get` asks for. `testing()` and `TinfraTesting` are gone, `TestContext` has `get`, and `tinfra test` starts nothing in advance. Connecting a container on a normal network to a process on the host stays out of 0.12. The pull request with the runner conformance suite makes it fail with an error that proposes `network: 'host'`.

**Block 4I, HTTP client, approved 2027-01-01.** `http.define`, `client`, `merge`, `transport` and `bind` replace `createHttpClient` and `defineHttpContract`. Each operation has `call`, `result` and `exchange`. Four types join the inventory so that declarations of exported clients can be emitted: `HttpRawClient`, `HttpOperationHandle`, `HttpExchange` and `Assertable`.

**Block 4I, generated contracts, approved 2027-01-01.** `http.bindGenerated({ endpoint?, credentials? })` uses the contract that `tinfra generate` writes, so one configuration generates, checks and tests without imports of generated files. `http.jsonSchemas` builds the validators that generated modules use, so a project needs only `tinfra`. The context of a client factory has `binding`. `generateServiceContract` returns `{ module, declarations }`. `generated`, `Generated`, `ManifestService`, `ManifestOperation` and the `contract` and `credentials` options of `bind` are gone.

**Block 6F, network faults, approved 2027-01-01.** `http.faults(net, { when? })` has `loseReply`, `unreachable`, `respond` and `latency`, each with `once()` or `always()`, and `during` runs one without a check. The registry lets `tinfra/protocols` and `clients/http/client` import `tinfra/protocols/network`, and `tinfra/protocols` import `tinfra/protocols/checks` for its types.

**Block 4I, sources, approved 2027-01-01.** A binding with an HTTP source takes `transform`, which changes the imported contract the same way in `generate` and `--check`. `conformance.source` checks a source adapter written outside the repository. A failed OpenAPI or TypeSpec source throws `SourceError`.

**Block 3, views of a shared client, approved 2027-01-01 (C1).** A client factory can state `scoped(client, { signal })`. The worker keeps one client and each test gets its own view, whose calls end with the test. HTTP, gRPC and web clients use it.

**Block 5, gRPC, approved 2027-01-01.** `grpc.client({ baseUrl | socketPath, security, service | services })`, `grpc.bind` and `grpc.bindGenerated` build clients from descriptors. Results add `endedBy` and `expectCode`, and `grpc.status` names the codes. Generation writes descriptors, not a `createClient`. A gRPC project declares `@bufbuild/protobuf` and `@grpc/grpc-js`. The registry adds the private module `tinfra/protocols/clients/generated`, shared by HTTP and gRPC.

**Block 8I, data, approved 2027-01-01.** A database resource takes `schema`, `database` and `collections`, and its tests get `client` without more configuration. The client connects when a test first uses it, so a refused connection fails at the first call. Each test has its own view of the shared connection. The `schema` and `documents` options of `bind` are gone.

**Block 9I, key-value, approved 2027-01-01.** `redis()`, `valkey()` and `dragonfly()`, and a component resource with a `keyValueDriver`, give `client` without more configuration. `store: true`, `Resource.store` and the `store` option of `bind` are gone. Redis has no `isolate`; a private instance is `fresh: 'test'`.

**Block 10, web, approved 2027-01-01.** `web.bind(driver)` is the client of a web binding. The worker shares one browser and each test opens its own contexts. Actions come from the facts that a model declares: `control: 'textInput'` gives `fill`, and a button or a link gives `click`. `webClient`, `WebModels`, `WebClientPage` and the generated `registry.d.ts` are gone. On the same date the maintainer approved that an example imports `./.tinfra/project.mjs` with its extension (`MODULE-004`) and keeps its generated `project.d.mts` (`STRUCT-007`).

**Test limit, approved 2027-01-01.** `tinfra test` gives each test 60 seconds unless the project or the test sets a limit. It applies to Vitest and `bun test`. A Vitest configuration with `test.projects` keeps the limit of Vitest, and `node:test` and hooks do not change.

**Wave 3 measurements.** One contract with 300 operations and 1,600 schemas, on the Linux workstation of the maintainer: `generate` takes 22 s, `tsc` 2.0 s and the first completion 815 ms. Importing `tinfra` takes 94 to 99 ms on Node and 55 ms on Bun. A first HTTP client and its first call take 8 to 11 ms on Node and 3 ms on Bun, without a contract.

**Closed phases.** At the start of wave 4, `finishedPhases` adds 3, 4, 5, 8, 9 and 10. The gate found one name left, `withSession`, whose withdrawal was already approved. `tinfra kit probe` now opens its session with `project.runtime.session`. Its types `Session` and `SessionOptions` left `tinfra/project` with it, as nothing public used them. Inside Tinfra the function stays, without a public entry.

**What wave 3 leaves unproven.**

- Firefox and WebKit were not run. Block 11 validates them.
- `introspect` from an installed package was not run against a real database.
- `conformance.runner` does not check `test.only`, retries or cancellation.
- The check for stale aliases covers those that point into the configured output folder. It does not read a `tsconfig.json` that is only named in `references`.
- The pair check of 7K was not run on gRPC, on generated clients or from an installed package. Blocks 6I and 7I do it.
- Some recordings of the website still show the old API. Block 11 or 45X updates them.

**Separate work in `main`:** a corrupt gzip gRPC reply ends the client process, [#290](https://github.com/tinfra-dev/tinfra/issues/290). It is not part of a wave. When it is fixed, block 5 checks that the fix still holds.

## Risks

- **`runtime/environment`** is where phases 2, 3 and 4 meet. That is why it has one owner per folder and one merge at a time.
- **Design errors show at the end of a wave**, not of a phase. The joint tests with installed packages are the control.
- **A core without its integration proves little.** Its phase is not accepted until the integration passes with real services.
- **Two copies during the work.** The inventory gate and the review of each integration must confirm that the old code is gone.
