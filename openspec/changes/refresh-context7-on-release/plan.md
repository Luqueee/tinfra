# Refresh Context7 on release

## Scope and decisions

After a `latest` publication, **Publish reviewed artifacts** asks Context7 to reindex `/luqueee/tinfra`. CI only; no package behavior changes. The job runs beside **record** with no token permissions and no checkout, so it cannot affect publication or the release record. Its failure marks the run failed.

## Phase 1 — Request the refresh after publication

**Contracts:** no public changes.

**Tests:** workflow only; checked with `actionlint` and `bun run check:specs`.

- [x] 1.1 Add the `context7` job to `publish.yml` and describe it in the distribution README.
- [x] 1.2 Run `actionlint` and `bun run verify:fast`.
- [x] 1.3 A maintainer adds the `CONTEXT7_API_KEY` Actions secret.
