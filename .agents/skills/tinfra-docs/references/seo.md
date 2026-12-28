# Discovery on the documentation site

Write for the developer's decision first. Someone searching for a way to isolate PostgreSQL tests may never have heard of Tinfra. Name the task, the technology and the relevant condition naturally. A page that helps that reader is more useful than several near-identical pages targeting variations of a phrase.

## Choose the canonical answer

Search existing titles, descriptions, headings and aliases before adding a page. Improve an existing answer if the intent is the same. A comparison should help someone choose, even when the other tool fits better. Keep sales copy, competitive slogans and search-only filler out of documentation.

Use a concise reader-facing title and a specific one-sentence description. For example, “Isolate PostgreSQL databases in Vitest” can lead with “Run test files against separate copies of the same migrated database on one PostgreSQL server.” Avoid repeating that sentence in the body. Use `seoTitle` only when the standalone search result needs context missing from the navigation label. Check the rendered title; do not append multiple product suffixes.

## Author the source, not the output

- Edit `website/content/docs/tinfra/<slug>.md`. The React site uses Vite and static prerendering. Tinfra's `index.md` maps to `/` and `guides/storage.md` maps to `/guides/storage/`. Nestlet pages start at `/nestlet/`. Use lowercase, hyphenated segments. Preserve public paths and linked heading IDs. Check inbound links before renaming a heading. Do not rely on a redirect that has not been configured.
- `website/src/server/docs-page.ts` and `docs.ts` define the input. Required: nonempty `title`, `description`, `group` and integer `order` unique across the library. Optional: `seoTitle` and a validated nonempty `languages` list where applicable. Do not invent metadata fields or use `languages` as a keyword list. Quote YAML containing `: `. Match the existing group and inspect neighboring orders; the editorial profiles are not navigation groups.
- The site renders the H1 and lead. Use `##` for sections and `###` for subsections in sentence case. Check the generated anchors in the rendered table of contents, especially punctuation, inline code and duplicate headings. Use descriptive root-relative links near decisions, for example `[isolate the database for each test](/recipes/parallel-postgres-vitest/)`.
- Use Markdown, not JSX. Put the essential explanation, conditions and code in indexable text. A diagram, tab or walkthrough may support the example but must not be its only explanation. Check the static HTML and the Markdown alternative without relying on client-side controls. Do not duplicate example files or hand-edit generated pages; follow their source notice and generator. Demo fixtures under `website/content/demos/sources/` use a `.txt` suffix.

## Check the published forms locally

From `website/`, install with `bun install --frozen-lockfile` and run `bun run build`. `src/build/check-site.ts` verifies internal destinations and fragments, titles, canonical and alternate links, metadata and discovery files. It cannot verify that an answer is useful or that an external source still says what the page claims.

Inspect the affected `dist/<slug>/index.html` and `index.md` (directly in `dist/` for the homepage). Check that the generated title, description, canonical URL, breadcrumbs and structured data agree with the visible page. The canonical origin comes from `src/lib/seo.ts`, not the preview address. Confirm `dist/sitemap.xml`, `robots.txt`, the combined indexes at `/llms.txt` and `/llms-full.txt` and library indexes under `/tinfra/` and `/nestlet/` via `src/app/publications.ts`. Search the site using the reader's phrase and follow the result. Inspect the plain-text version as a coding agent would: imports, filenames, prerequisites and assertion must survive extraction. A successful build does not prove external indexing. Never submit or publish as part of editorial review.
