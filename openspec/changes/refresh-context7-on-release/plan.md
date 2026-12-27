# Refresh Context7 on release

## Scope and decisions

After a `latest` publication, **Publish reviewed artifacts** calls **Context7 refresh**, which asks Context7 to reindex `/luqueee/tinfra`. CI only; no package behavior changes. The job runs beside **record** with only `actions: read` and no checkout, so it cannot affect publication or the release record. Context7 refuses refreshes less than 10 days apart (`too-early`): that answer succeeds without a marker and a daily schedule retries. A `context7-<version>` artifact avoids repeating a refresh. Any other failure marks the run failed.

## Phase 1 — Request the refresh after publication

**Contracts:** no public changes.

**Tests:** workflow only; checked with `actionlint` and `bun run check:specs`.

- [x] 1.1 Add `context7-refresh.yml`, call it from `publish.yml` and describe it in the distribution README.
- [x] 1.2 Run `actionlint` and `bun run verify:fast`.
- [x] 1.3 A maintainer adds the `CONTEXT7_API_KEY` Actions secret.
