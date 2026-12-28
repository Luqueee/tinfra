# Joint documentation preview

## Scope and decisions

Replace the obsolete independent Astro site (§22) with a static preview for Tinfra
and Nestlet, using the current portfolio documentation and examples. Keep both
libraries and machine-readable formats. Use tinfra.dev as the future canonical
host. Keep the portfolio, public metadata, live workflows and DNS unchanged until
cutover is approved. Refresh source content before cutover to avoid divergent edits.
The maintainer asked for the portfolio's own React components, so the site is the
portfolio's Vite, React and prerender setup trimmed to both libraries, not Astro. The
logo is the hat mark and wordmark from the Tinfra video. Open directly on the
Tinfra introduction, with working examples and a walkthrough instead of a separate
Tinfra project article. Keep the sketches on both introductions and the Nestlet story.

## Phase 1: Serve both libraries locally

**Contracts:** No package or API changes.

**Tests:** Compare routes and anchors, try navigation and examples on desktop
and mobile, check Markdown, search and canonical metadata. While iterating solely on
documentation, use `bun run verify:docs`; `verify:fast` and CI still gate the final change.

- [x] 1.1 Migrate the guides, demos and Nestlet project page into website/.
- [x] 1.2 Provide shared navigation, discovery files and a safe cutover path.
- [x] 1.3 Build the site, inspect the preview and run repository checks.

## Public paths

Serve the Tinfra introduction at `/`, its guides and references directly under the
root, and Nestlet under `/nestlet/`. Keep `/projects/nestlet/` for the project story.
The root agent files cover the whole site; `/tinfra/` and `/nestlet/` contain
library-specific agent files. Redirect old HTML and Markdown URLs permanently.
Verify both URL trees, agent files, redirects and fragment targets before cutover.

## Cutover constraints

The portfolio remains authoritative until the switch. Reconcile content against
`Luqueee/portfolio` at `7400137fbaca191f6533640184f45336707a9bdd` plus the unpinned demo
commands. Preserve the `.txt` suffix on raw code fixtures. Move release sync, example checks
and Nestlet reference and changelog jobs to `website/` before retiring those jobs there.
After the website branch lands, check the GitHub edit links, deploy `website/dist` behind
HTTPS and verify both library paths before changing any links or DNS. Redirect only
`/docs/tinfra`, `/docs/nestlet` and their descendants, including Markdown and agent files,
on the portfolio to `/` and `/nestlet/` respectively, preserving the remaining path
and using `/tinfra/` for Tinfra's library-specific agent files. Send legacy Tinfra aliases directly to the new
canonical paths. Keep the portfolio home, blog and project pages live. Repoint package
metadata, Context7 and webmaster sitemaps after HTTPS and redirects pass.
