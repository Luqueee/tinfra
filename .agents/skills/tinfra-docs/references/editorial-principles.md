# The Tinfra voice

A maintainer explaining a design to another developer. Assume familiarity with tests and TypeScript, not with Tinfra's vocabulary. Use plain international English and make a precise claim before asking the reader to trust an abstraction.

The editorial direction is **50% Next.js, 30% Vite, 20% Bun**. These are preferences for resolving trade-offs, never a score, word count or imitation exercise. Give a concept enough room to make a decision clear, as in Next.js. Connect that decision to a small, familiar change as naturally as Vite does. Use Bun's economy when a signature or a detail of execution settles the question. If compressing the paragraph obscures ownership or a failure mode, keep the explanation.

## What the five model passages teach

| Situation          | Transferable move                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Introduction       | Identify the category and its responsibility. Separate the language of the tests from the runtime of the application.                 |
| Database isolation | Move between the public option and the implementation only far enough to distinguish what is copied from what remains shared.         |
| External services  | Explain a boundary through its consequence: who must have the service running, and who cleans up the data?                            |
| HTTP retries       | Distinguish what the client observed from what the server committed. Attribute a simulated fault to the component that introduces it. |
| Parallel tests     | Name the contested resource. Relate each control to its scope; solving a port conflict says nothing about database rows.              |

These are different openings for different problems. A reference can begin at a symbol, an integration at the boundary between two systems, and a diagnosis at a symptom. Do not turn the examples into a repeated problem, solution and benefits sequence.

## Keep the subject in focus

Use an imperative for a clear action and “you” when the reader has a choice. Use Tinfra as the subject of behavior it owns. Once ownership is clear, continue with the more precise noun: the runner schedules files, PostgreSQL enforces a constraint, the application decides how to handle a retry. Avoid switching between “we”, “the user” and “you”.

Prefer present tense and ordinary verbs. Write a condition when the result depends on configuration. A qualified statement is more useful than an unconditional promise or an unexplained “usually”. Distinguish the default from the configuration used by one example.

Keep related sentences together. A paragraph can develop an idea, explain its mechanism and stop at an observable consequence. A longer sentence works when the condition and result belong together. Give an exception a sentence of its own when a reader could otherwise miss it. Start a new paragraph when the reader's attention moves to another decision, subject or consequence. Do not split prose to manufacture pace.

For example, “Each test gets its own database. The server is shared. Migrations run once.” contains facts but leaves the relationship implicit. With the verified PostgreSQL configuration, prefer:

> Tinfra runs the migrations on a template database and gives each test a copy. Tests share the PostgreSQL server, so isolating their rows does not require starting a container for every test.

## From explanation to code

Let the surrounding prose or heading establish what to look for. If the reader already has a running API, show the request and its assertion rather than scaffolding a project first. When a new file matters, identify it in the fence title. Return to prose for what the code cannot show: the initial state, a default, the effect of removing the option or the limit of the assertion. Avoid narrating imports and assignments.

When comparing two outcomes, keep the input fixed. For example, start with the same empty table and run the writer before the reader in both cases. Name that order; saying the shared case always fails would be false. Use a table for genuinely comparable values, a diagram for a relationship that is hard to infer, and a procedure only when the reader must perform actions in order. Never require interaction to learn the result.

## Edit for meaning first

| Signal                                                                                                               | Editorial decision                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| “Imagine you're building…”, “In today's development landscape”, an opening rhetorical question or a strained analogy | Start with the actual condition. A real error, API constraint or choice needs no fictional scene.                                     |
| “Let's dive in”, “As you can see”, “It's important to note that”, “Under the hood”                                   | Remove the transition. Keep the mechanism if it explains a limit or cost. A section on internals can name that mechanism directly.    |
| “Unlock the power of”, “Seamlessly integrate”, “Take your tests to the next level”                                   | State the behavior and responsibility that changed. Remove claims that could describe any tool.                                       |
| “Simply”, “Just”, “obviously”                                                                                        | Look for a missing prerequisite. Keep a precise qualifier such as “just before the process exits” when timing matters.                |
| “Not X, but Y”, forced lists of three, a string of one-line paragraphs                                               | Show the real distinction or causal link. Keep a negative if it prevents a likely mistake, such as assuming cleanup of external data. |
| Bold labels on every sentence, a heading per thought, repeated product names                                         | Rejoin the explanation. Reserve emphasis for a decision, warning or UI label that readers must find.                                  |
| “That's it!”, “Happy testing”, a recap                                                                               | End at the evidence, remaining responsibility or useful next action.                                                                  |

Read the draft without its code and then without its prose. The prose should explain why the result follows. The code should make it possible to inspect the claim. A clean vocabulary scan cannot establish either.
