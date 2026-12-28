# Sources

These observations come from a December 2026 reading of the linked pages, sampling relevant sections of long guides. They describe editorial choices, not a statistical analysis or a source of Tinfra behavior. The background reading after the eight profiles is historical context, not a second set of rules.

## Direction

Aim for the writing of a serious TypeScript ecosystem project, readable by people whose first language isn't English. The main influences, in order of weight, are Next.js for explaining concepts, Vite for the flow from one idea to the next and Bun for precision. The 50/30/20 shorthand for that mix is a sense of emphasis, not something to count or measure on a page.

Across the sites below, sentences in running text are mostly short to medium, with longer ones where a cause and its effect belong together. Follow that variation. Don't set a length target or cut a sentence until the reason drops out of it.

For Tinfra:

- Address the reader as "you" for choices and actions ("set `isolate: 'test'` if tests write rows"). Name Tinfra as the subject for behavior ("Tinfra waits until the service is ready").
- Introduce a concept at the point where a default, limitation or decision needs explaining. Include code when the reader can learn something by changing it.
- State a limitation next to the feature it limits, with what to do instead.
- Use one term for one thing, and link or define it the first time.
- Explain a design choice when it changes what the reader should do. Skip project history and promotion.

## Docs sites studied

Each entry: what was read, what to borrow and what not to.

### Next.js

[Documentation home](https://nextjs.org/docs), [Getting Started](https://nextjs.org/docs/app/getting-started), [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components), [`use client` reference](https://nextjs.org/docs/app/api-reference/directives/use-client).

- The home page defines the product in two sentences, then says what tutorials, guides and reference are each for, and lists assumed knowledge with a place to get it.
- The concept page starts from default behavior and the need that departs from it, says what the page covers, and helps you choose with two parallel "use this when you need" lists before explaining mechanics.
- Explanation builds in order: choice, mechanism, then tasks. A new term (boundary, hydration) is defined where it first matters.
- Code follows a sentence that says what it demonstrates; the prose after it gives the consequence, such as which fields to pass as props and why.
- The reference page is narrower than the guide: definition, placement rule, constraint with a wrong example, link to the upstream reference.

Don't borrow: repeated language variants, stacked notices, generic encouragement or a first-run page that is mostly a directory of links.

### Vite

[Getting Started](https://vite.dev/guide/), [Why Vite](https://vite.dev/guide/why), [Features](https://vite.dev/guide/features), [Shared options](https://vite.dev/config/shared-options).

- Features are introduced against what the platform already does: bare imports fail in the browser, so Vite rewrites them. The reader learns why the feature exists from the failure.
- "Transpile Only" is a model for a limitation: what Vite doesn't do, why, and the command to run instead.
- The rationale connects a development bottleneck to a design decision and explains why production builds still require different work.
- Getting Started anticipates the surprise a reader will notice (`index.html` at the root) and says it is intentional.
- The configuration reference repeats one shape per option: type, default, short behavior, example, link to the guide.

Don't borrow: product positioning at the end of a rationale, exclamations in instructions, or long runs of package-manager variants and side notes before the first result.

### Bun

[Introduction](https://bun.sh/docs), [Quickstart](https://bun.sh/docs/quickstart), [File I/O](https://bun.sh/docs/runtime/file-io).

- The quickstart alternates one instruction, the code and the expected output, then states what you built.
- API prose names exact types, defaults and edge behavior: `Bun.file` doesn't read the file when created, and a missing file has size 0.
- A data-loss hazard is stated where it happens: writing to a file while a stream still reads it empties it.
- The page ends with a compact type listing for lookup.

Don't borrow: speed multipliers and "heavily optimized" inside task pages, the general primer on what a runtime is within a product introduction, or reference fragments that run with almost no connecting explanation.

### Vitest

[Getting Started](https://vitest.dev/guide/), [Mocking](https://vitest.dev/guide/mocking), [`test` reference](https://vitest.dev/api/test).

- A trivial function is enough to show the whole loop: source file, test file, script, expected output, next page.
- A known trap is warned about at the step where it bites (`bun run test` against `bun test`).
- The mocking page separates learning (tutorial), lookup by intention ("I want to…") and API, and puts each limit under the affected example.
- The reference gives signatures, then behavior in plain sentences (a rejected promise fails the test), then working and failing forms side by side.

Don't borrow: conversational filler, generic reminders or a cheat sheet in place of an explanation of when to choose each approach.

### Playwright

[Installation](https://playwright.dev/docs/intro), [Writing tests](https://playwright.dev/docs/writing-tests), [Authentication](https://playwright.dev/docs/auth), [`Locator` reference](https://playwright.dev/docs/api/class-locator).

- Tutorials state outcomes first and end with next tasks. The tone is direct: what happens, then what you don't need to do.
- The authentication guide offers strategies with "when to use" and "when not to use", tied to a concrete condition (tests that change server state).
- A security risk is explicit and next to the file that causes it: saved browser state can impersonate the account.
- The reference uses the same order for every method: what it does, when it surprises you, usage, arguments, return type.

Don't borrow: "tests are simple" and "rich tooling" claims, feature inventories in the first paragraph, or "You will learn" lists on short pages.

### Stripe

[Documentation home](https://docs.stripe.com/), [Checkout quickstart](https://docs.stripe.com/payments/quickstart), [Webhooks](https://docs.stripe.com/webhooks), [Idempotent requests](https://docs.stripe.com/api/idempotent_requests).

- The home page routes by what you want to do before listing products.
- The webhooks guide covers the whole job: register, test locally, handle, then production failures such as duplicate delivery and bursts.
- The idempotency reference leads with a request, then says exactly what is stored, what a retry returns, when keys are removed and which requests can be retried. This is the standard to meet for retry, isolation and cleanup behavior.
- Security consequences are attached to the operation introducing the risk, including creating a checkout session.

Don't borrow: interactive layouts that read as repeated steps for every language when flattened to text, parentheses carrying whole definitions, or dense version-by-version conditions in one paragraph.

### Vue

[Introduction](https://vuejs.org/guide/introduction.html), [Reactivity fundamentals](https://vuejs.org/guide/essentials/reactivity-fundamentals.html), [Reactivity API](https://vuejs.org/api/reactivity-core.html).

- The guide answers the question the example raises ("why `.value`?") with the mechanism, and labels simplified code as pseudocode.
- "Which to choose?" compares the options' costs and ends with a recommendation by situation.
- The reference keeps one shape (description, type, details, example, see also) and links back to the concept.

Don't borrow: tutorial "we", reassurance ("don't worry"), rhetorical framing or two API styles woven through one page.

### Testcontainers for Node.js

[Home](https://node.testcontainers.org/), [Usage](https://node.testcontainers.org/quickstart/usage/), [Wait strategies](https://node.testcontainers.org/features/wait-strategies/).

- The quickstart is a complete test with start and cleanup, followed by the question a reader has after running it (why did it take seconds?) and then the shorter module version.
- The feature page states the default readiness rule before the overrides, then gives one sentence and one snippet per strategy, with time units.

Don't borrow: a snippet catalog with no guidance on which strategy fits, examples whose image and port don't plausibly go together, or switching between `import` and `require` across pages.

## Page types

Keep the types separate and link between them, as most sites above do. A tutorial takes one path to a result you can see. A guide helps you choose and finish a task, including failure and cleanup. A concept explains behavior and its reasons. A reference answers a lookup in a repeated shape, with defaults, errors and limits, and leaves the narrative to guides.

## Style guides

- Google developer documentation style guide: second person, active voice, present tense, sentence-case headings, imperative task headings, timeless wording ("currently", "new"), descriptive link text, few notices, placeholders. https://developers.google.com/style/highlights
- Microsoft Writing Style Guide: one action per step, scannable content, copyable and runnable code examples. https://learn.microsoft.com/en-us/style-guide/welcome/
- Kubernetes documentation style guide and content types: concept, task, tutorial and reference templates; no "please", "just", "simply", "easy"; no "we"; present tense; meaningful example names. https://kubernetes.io/docs/contribute/style/style-guide/ and https://kubernetes.io/docs/contribute/style/page-content-types/
- GitLab documentation topic types: concept, task, reference, troubleshooting; task titles start with a verb; no "Overview" titles. https://docs.gitlab.com/development/documentation/topic_types/
- GOV.UK A to Z: plain replacements for leverage, robust, streamline; bold used sparingly. https://www.gov.uk/guidance/style-guide/a-to-z-of-gov-uk-style
- Write the Docs principles: skimmable, exemplary, current, nearby. https://www.writethedocs.org/guide/writing/docs-principles/
- Diátaxis: the four documentation types and keeping them apart. https://diataxis.fr/

## Machine-written text

- Wikipedia, "Signs of AI writing": vocabulary list, pattern catalogue (participle tails, copula avoidance, negative parallelism, rule of three, summaries, hedging), and the warning that surface fixes don't fix the underlying vagueness. https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing
- Kobak et al., excess vocabulary in 15 million PubMed abstracts after LLMs arrived. https://arxiv.org/abs/2406.07016
- Developer complaints about generated docs being verbose and formulaic. https://news.ycombinator.com/item?id=47443129
- Simon Willison on unreviewed generated text. https://simonwillison.net/2024/May/8/slop/

## Reader testing

The [doc-coauthoring workflow](https://github.com/anthropics/skills/blob/main/skills/doc-coauthoring/SKILL.md) informs the independent reader check. Give the reader the draft without the author's explanation so missing context remains visible.
