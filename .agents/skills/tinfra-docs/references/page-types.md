# Choose a page by intent

Use [Diátaxis](https://diataxis.fr/) to distinguish learning, doing, understanding and looking up. Tinfra also needs entry points for evaluation and discovery. These profiles describe the reading experience, not required headings, sidebar groups or a fixed order. The quoted lines illustrate voice; verify them against the release before reuse.

## Introduction

A developer evaluating TypeScript integration testing wants to know what Tinfra manages and whether it fits an existing application. Give a calm, selective account of scope. Identify the tool, show one short test in context and make a less obvious capability visible through its outcome. Keep setup elsewhere unless one command reaches a useful result. Close with routes by intent rather than a feature inventory.

> Tinfra runs the services your integration tests depend on. The tests use TypeScript, but the application can be a separate process written in another language.

## Getting started

Someone with no project is searching for a first successful run. Be direct and reassuring through precision. State the runtime, network access and directory requirements before the shortest supported command. Identify the files it creates and show the one assertion worth inspecting. Finish when the reader can recognize success and rerun the test. Defer alternative runners.

> Run `npx tinfra create demo` in a directory that does not contain `tinfra-demo`. The command creates the project and runs its HTTP test.

## Tutorials

A developer learning a technique needs a guided experiment. Explain enough to predict each change. Keep one runnable project throughout; introduce the starting state, change a single condition, inspect the result and restore a working test. Show complete files at first use and locate later edits precisely. End with a check the reader can repeat independently.

> Leave the server unchanged and change the expected greeting in `greeting.test.ts`. The request still succeeds, but the assertion on the response body fails.

## How-to guides

A developer already has a goal, such as testing an existing HTTP API. Use task verbs and assume familiarity with their own project. Name applicable conditions, show the smallest relevant edit in its file and give the command or observation that confirms it. Put alternatives at the choice they affect. Close with cleanup if the operation leaves state behind.

> Set `baseUrl` to the address of the running service. Use the same client for requests that share that address.

## Concepts

A reader trying to explain observed behavior needs a mental model. Describe the mechanism and its limits in connected paragraphs, not numbered instructions. Use one contrasting case or a small excerpt if it distinguishes otherwise similar terms. Finish with the practical implication or a link to the task it informs.

> A binding gives a resource a name in the project. Declaring the binding describes what to start; it does not start the process when the configuration file is imported.

## Recipes

An experienced developer wants a reproducible solution to a particular combination of constraints. Name the scenario, assumptions and invariant. Show how the pieces connect, using runnable files or precise links to a complete example. Keep the decisive assertion beside the failure it detects. End with the boundary of the proof, including what changes under other conditions.

> The proxy drops the reply after Billing saves the invoice. The retry must return the original invoice ID, and the database must still contain one invoice.

## Integrations

A team adopting Tinfra alongside an existing runner or platform wants compatibility and ownership details. Describe both sides of the boundary. Give supported ranges where needed, the adapter import, the relevant configuration and a representative invocation. Place environment-specific constraints next to the integration point. End with a signal that proves the systems worked together.

> Keep the assertions from Vitest. Pass the adapter from `tinfra/vitest` to `t.test` so the callback can use resources from the project.

## API reference

A caller looking up a symbol needs exact, neutral contract details. Identify the public import and signature, then cover parameters, defaults, return type, errors, lifecycle and stability where applicable. Explain an overload with a minimal valid call rather than a tutorial. Finish at the last relevant constraint or link to a worked use. Never substitute a simplified signature for the public declaration.

> `external()` takes an object of string outputs. The returned resource exposes those values without starting a service.

## CLI reference

A terminal or CI user needs syntax, effects and failure semantics. Use the command's actual spelling, accepted argument combinations and defaults. Show a realistic invocation with its working directory, separating stdout from commands. State files written, overwrite behavior and verified exit statuses. End with recovery information or the related command, not onboarding.

> `tinfra create demo` writes to `tinfra-demo` in the current directory. If that path already exists, the command stops without replacing it.

## Troubleshooting

A blocked developer searches by symptom or exact diagnostic. Use a neutral heading they will recognize. Begin with a discriminating check, distinguish plausible causes and give the least destructive remedy first. Quote only reproduced errors and show the command or observation that confirms recovery. Finish with the next diagnostic if the symptom persists.

> Check whether `tinfra-demo` already exists in the directory where you ran the command. To keep the existing project, run the command from a different directory.

## Comparisons

A team choosing between approaches needs a fair decision boundary. Match versions, task and assumptions. Compare the same operation on each side with parallel snippets only if they clarify who does the work. Cite the other tool's documentation and separate defaults from capabilities. End with a condition under which each choice fits, without declaring a winner.

> If your tests already manage a container with Testcontainers, consider what else the suite starts. A database and an application process have different readiness checks, and the application needs the database URL.

## Examples

A developer looking for runnable code wants to select and inspect a project quickly. Group by prerequisites or capability. Give each entry a stable source link, runtime and external dependencies, the command from a named directory, and the assertion that makes the example useful. Prefer a compact catalog over repeated source listings. End at the source, expected observation or related recipe.

> The database example inserts a user in one test and checks that another test starts with an empty table. It also checks a foreign key against PostgreSQL.

## When to separate material

Keep supporting context that changes the reader's next decision. Split independent tasks with different prerequisites, a full option list inside a guide, or a mechanism that needs sustained explanation during a procedure. Keep the public path and inbound anchors for the original intent. Link to the canonical explanation rather than repeating it. A page type is not a request to create another page.
