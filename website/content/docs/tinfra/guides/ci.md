---
title: 'Run integration tests in GitHub Actions'
description: 'Run tinfra test on a GitHub-hosted runner, check generated files and keep secrets out of shared logs.'
group: Guides
order: 95
seoTitle: 'Run integration tests in GitHub Actions | Tinfra'
---

A GitHub-hosted `ubuntu-latest` runner has Docker, so container resources need no `services` block in the workflow: Tinfra starts and removes the containers itself, as it does on your machine. The workflow only has to install your dependencies and run the tests.

## Before you start

- `tinfra`, `@tinfra/cli` and `vitest` in `devDependencies`, with a committed `package-lock.json`.
- Run `npx tinfra test` locally first so you have a result to compare with the CI run.

## Add the workflow

```yaml title=".github/workflows/integration.yml"
name: integration
on: [push, pull_request]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npx tinfra test
```

If a service is written in Go, add `actions/setup-go` before `npm ci`.

## Check generated files

If you commit contracts, database schemas or Compose types, add a step before the tests for each generator you use. A check fails when a committed file no longer matches its source; regenerate the file locally, review the diff and commit it.

```yaml title=".github/workflows/integration.yml (steps)"
- run: npx tinfra generate --check
- run: npx tinfra introspect db --check
```

Even without these steps, `tinfra test` stops before it starts resources when local generated files are out of date.

## Secrets in logs

The workflow above deliberately uploads no service logs, because they can contain application data. To diagnose a failure, use disposable credentials and run `npx tinfra test --logs test-logs --redact DATABASE_URL`. Redaction replaces only literal values of at least 8 characters in the files; it does not catch encoded values or cover console output. Review the files before sharing them, and if you upload them, restrict who can access them and how long they are kept.

A run without a terminal does not wait when a test fails with `keep: 'on-failure'`. See [reproduce a CI failure](/docs/tinfra/guides/troubleshooting#reproduce-a-ci-failure).
