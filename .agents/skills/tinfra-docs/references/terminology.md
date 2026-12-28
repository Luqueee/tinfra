# Tinfra vocabulary

Use one name for one thing. Introduce a term through the behavior that makes it useful. Keep identifiers, commands, flags, paths and types in code font. The current public contract wins if a name changes; update this glossary with the evidence.

| Term                           | Meaning and distinction                                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tinfra, `tinfra`               | Product in prose; package or command in code. Name `@tinfra/cli` when the distribution matters.                                                                                       |
| project, project file          | The builder exported from `tinfra.config.ts`, and the file that exports it. A Kit plan is a different object.                                                                         |
| binding                        | A named resource or value in a project. A dependency is the relationship between bindings.                                                                                            |
| resource                       | A description passed to `bind`, not a running instance.                                                                                                                               |
| service, job                   | `service()` describes a process started from a command. `job()` describes a command that runs once. Qualify “Compose service” when that is the intended meaning.                      |
| container                      | A container resource or the container it starts. Name the engine if it matters. Do not equate it with a VM.                                                                           |
| value                          | An in-process value registered with `value`. Name its scope and disposal behavior when they affect the test.                                                                          |
| outputs, `ref`                 | Named strings such as `url` or `port`. `ref(db, 'url')` refers to an output for another resource.                                                                                     |
| managed, external              | Tinfra manages the lifecycle of resources it starts. `external()` supplies outputs for a borrowed system. Borrowing does not prevent tests from changing data.                        |
| plugin, runner, adapter        | `use` registers a plugin. Vitest, `node:test` and `bun:test` execute tests. The adapter passed to `t.test` connects the runner to the project.                                        |
| client, contract               | The client performs operations. A contract describes those operations. A validator or database schema is not the whole HTTP contract.                                                 |
| scope                          | Lifetime: `session` for a run, `suite` for a test file, `test` for a single test. State which object is scoped; a worker is not a synonym for a session.                              |
| isolation, fresh resource      | `isolate` can give a test or suite a copy of a migrated database. `fresh` starts a separate resource instance at the chosen scope. Do not describe a copy as a new PostgreSQL server. |
| source, artifact, drift        | Input to generation, generated file and difference between that file and the result of regenerating it. Distinguish stale evidence from a confirmed difference.                       |
| generate, introspect, discover | Match the command: `tinfra generate`, `tinfra introspect` for a database catalog, `tinfra discover-web` for web routes. Distinguish reading source from running a browser.            |
| workspace                      | A place to run a service through `@tinfra/workspaces`. Say “monorepo package” when discussing package management instead.                                                             |

When describing HTTP failures, distinguish an attempt, a committed change and the response received by the caller. Use “idempotency key” for the identifier the application uses to recognize a repeated operation. Name the application behavior that prevents duplication; the header alone cannot do it.
