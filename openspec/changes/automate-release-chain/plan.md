# Automate the release chain

Releasing 0.3.0 showed two weak points of the manual process: nothing required a changeset, so #186 to #194 shipped without a changelog entry, and publication needed the run ID, source SHA and version of the stable build copied by hand. CI and tooling only; no package behavior changes.

## Phase 1 — Require changesets and chain the release workflows

- [x] `changeset-required.sh` classifies a pull request's changed paths: package changes outside READMEs and tests need an added or edited changeset; a release pull request (it deletes changesets) needs none. Tests cover each case.
- [x] The **Changeset** workflow runs the base version of the rule on every pull request event, including label changes; the `no-changeset` label skips it.
- [x] **Release chain**: a push to `main` that leaves an unpublished stable version in `packages/tinfra/package.json` dispatches **Release alpha** with the `stable` channel; a successful dispatched stable run on `main` dispatches **Publish reviewed artifacts** with its run ID, source SHA, version and `latest`. The `npm-publish` approval and the publish preflight are unchanged; alpha builds stay manual.
- [x] Distribution and architecture READMEs describe the flow.
- [x] After merge: create the `no-changeset` label.
- [x] See the chain run on the next release. Releasing 0.4.0 started the stable build, but publication was never requested: a run dispatched with `GITHUB_TOKEN` emits no `workflow_run` event, so the listening job never fired, and `publish.yml` was dispatched by hand. Release alpha cannot request it either, because the publish preflight requires a completed, successful source run.

## Phase 2 — Record each release

- [x] **Publish reviewed artifacts** gains a `record` job after `publish`: it tags the source commit `v<version>` and creates the GitHub release (changelog section, packages, digests, `SHA256SUMS`) from the published artifact, and skips a version that already has one.
- [x] `v0.2.0` and `v0.3.0`, which were published without one, are recorded with the same step.

## Phase 3 — Chain without `workflow_run`

- [x] **Release chain** dispatches Release alpha, finds that run by workflow, branch, event, commit and dispatch time, waits for it with `gh run watch --exit-status`, checks its single `tinfra-<version>` artifact and dispatches **Publish reviewed artifacts**. The `workflow_run` trigger is removed; the publish preflight and the `npm-publish` approval are unchanged.
- [ ] See publication requested automatically on the next release.

## Open questions

- Making **Changeset** a required check needs branch protection, which only the maintainer can configure.
