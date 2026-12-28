# Review a Tinfra page

Prioritize a wrong promise, unsafe command or missing prerequisite over a stylistic preference. For a review request, cite the affected passage, the decision a reader could get wrong, the evidence and a specific correction. Do not silently rewrite unrelated pages.

## Read for meaning

- Identify the intended reader and task from the title and lead alone. Does the page answer that question before asking the reader to follow a link? Does its depth fit the page type?
- Read the first sentence of each paragraph together. Follow the subject through the rest of the paragraph. Restore missing causal links and join fragments that develop one idea. Vary sentence length without enforcing a quota. Read awkward passages aloud.
- Ask what would be lost if a sentence disappeared. Preserve reasons, defaults and limits even when they take space. Replace generic claims with a concrete behavior. Check for mechanical contrasts, repetitive openings and lists that conceal a relationship.
- Check the editorial balance: a clear model or decision, a natural path to its example and precise implementation details where they affect the outcome. A reference can be much denser than an introduction.

## Challenge the facts

- Compare release, public types, implementation and actual test assertions. Check names against [terminology](terminology.md). Identify support status, required tools and what is shared, started or left running.
- Apply [sample verification](code-samples.md) from a clean starting state. Reproduce intentional failures. Look for an implementation bug that could pass the sample. Confirm the text does not promise more than the test observes.
- Verify that essential context survives copying. No secrets, unresolved verification notes, fabricated diagnostics, unstated local files or silent destructive steps.

## Optional wording scan

From the repository root:

```sh
.agents/skills/tinfra-docs/scripts/check-style.sh website/content/docs/tinfra/index.md
```

Bash and awk only. The scanner prints the file, line, question and original line for each candidate. Success is silent. Both clean scans and suggestions exit 0; missing, unreadable or invalid inputs exit 2. Do not use the hit count as a gate. For example, “just before shutdown” may be exact. Fix the claim or keep it deliberately.

This line-oriented aid covers ordinary fences, inline code and simple links. It scans single-line titles and descriptions, not arbitrary YAML or nested Markdown. Check multiline prose, nested links, quoted commands and code comments by hand. A clean scan says nothing about accuracy, rhythm or comprehension.

## Test comprehension independently

For a new page or substantive rewrite, give a fresh reader only the draft with its links. Do not include your rationale or expected answers. Ask them to identify the task, what Tinfra handles, what remains theirs and what observation would change their conclusion. For a procedure ask what they would type first, what they expect and where they would have to guess. For a reference ask them to resolve one concrete call or failure. Correct the point of confusion and repeat with a fresh reader when possible. If no independent reader is available, mark that check outstanding; self-review is not equivalent.

## Check the surface

Apply [site verification](seo.md) to public changes. Check a desktop viewport and 390 px, light and dark themes, keyboard access, copy behavior, search, anchors and no-JavaScript reading. Verify Markdown as well as HTML. Include the repository's required checks. For skill-only changes, validate the drafts outside the published tree; do not generate public pages to test wording.

Report what changed, what was executed, what was checked only against source, and remaining risks. Never mark a claim verified solely because a build passed.
