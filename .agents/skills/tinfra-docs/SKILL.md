---
name: tinfra-docs
description: Write, edit, verify or review Tinfra documentation in website/content/docs/tinfra, including examples, release updates, reference material, search discovery and explanations that are correct but hard to follow. Use for editorial calibration before changing the public site.
license: MIT
---

# Tinfra documentation

Write in English for developers who understand their application but may never have used Tinfra. A reader should be able to predict what the test will observe, explain which part Tinfra handles and decide what to do next.

## Start with the reader

In working notes, name the reader, the question that brought them here and the evidence that would answer it. Read the actual page, adjacent pages and the relevant sections of [editorial principles](references/editorial-principles.md) and [page types](references/page-types.md). Choose one primary purpose. For a local correction, keep the page's shape and check the affected claim and its callers.

## Work from evidence

1. Establish what ships. Use [code samples and verification](references/code-samples.md) for commands, APIs, requirements, failures or lifecycle claims. Resolve names with [terminology](references/terminology.md). Never infer a feature from editorial examples.
2. Draft the smallest explanation that preserves the reason, the behavior and its consequences. Let the reader see the relevant code without navigating a sequence of controls. For tone decisions, compare a nearby case in [writing examples](references/writing-examples.md).
3. For a public page, check [site and discovery](references/seo.md) before changing metadata, headings, links or examples. Never edit generated output.
4. Apply the [review checklist](references/review-checklist.md). Report evidence, unresolved assumptions and checks you could not run. Do not treat a style scan as approval.

For editorial maintenance only: [research and sources](references/sources.md) explain the choices. Compare the [validation drafts](validation/drafts.md) with the [critical review](validation/review.md) after forming your own judgment. These files are not product documentation. A request to review or calibrate this skill does not authorize rewriting public pages.
