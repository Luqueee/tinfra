# Find and run the published library

Only documentation, indexing configuration and package metadata change. The public guides live in Luqueee/portfolio, not the historical Astro site. Keep examples and API documentation here; do not mirror the site or change runtime contracts.

## Phase 1 — Align the public entry points

- [x] Link both READMEs and package homepages to canonical guides, distinguish released and preview APIs, and scope Context7 to consumer documentation.
- [x] Validate the configuration against the Context7 schema, run the published demo and README example outside the workspace, and run `bun run verify:fast` (including `check:specs`). No registration or publication.
