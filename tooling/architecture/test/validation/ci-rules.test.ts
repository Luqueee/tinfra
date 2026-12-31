import { delimiter, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import { makeDirectory, removeTree, tempDir } from './policy-fixture';

const rules = resolve(import.meta.dir, '../../src/validation/project-rules');

function bash(args: string[], input: string): string {
  const result = Bun.spawnSync(['bash', ...args], { stdin: Buffer.from(input) });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

function scope(paths: string[], script = 'ci-scope.sh'): string {
  const input = paths.length ? `${paths.join('\0')}\0` : '';
  return bash([resolve(rules, script)], input);
}

const goWasm = (paths: string[]): string => scope(paths, 'go-wasm-scope.sh');

/** `changes` are `[status, path]` pairs, as `git diff --name-status -z --no-renames` prints them. */
function changeset(changes: readonly (readonly [string, string])[]): string {
  const input = changes.map(([status, path]) => `${status}\0${path}\0`).join('');
  return bash([resolve(rules, 'changeset-required.sh')], input);
}

/** `diff` is the body of `git diff --no-renames -U0` over API reports and changesets. */
function breaking(diff: string, version: string): string {
  const script = resolve(rules, 'breaking-bump.sh');
  return bash([script, version], diff);
}

const report = (lines: string) =>
  `diff --git a/packages/tinfra/etc/index.api.md b/packages/tinfra/etc/index.api.md\n--- a/packages/tinfra/etc/index.api.md\n+++ b/packages/tinfra/etc/index.api.md\n@@ -10 +10 @@\n${lines}\n`;
const changesetFile = (level: string) =>
  `diff --git a/.changeset/x.md b/.changeset/x.md\nnew file mode 100644\n--- /dev/null\n+++ b/.changeset/x.md\n@@ -0,0 +1,5 @@\n+---\n+'tinfra': ${level}\n+---\n+\n+Change.\n`;
const removedDeclaration = report(
  '-    keys(pattern?: string): Promise<string[]>;\n+    keys(pattern?: string, options?: KeysOptions): Promise<string[]>;',
);

describe('ci-scope.sh', () => {
  it('selects the lightweight path only for explicitly allowed documentation', async () => {
    expect(scope(['README.md', 'tooling/architecture/README.md'])).toBe('docs');
  });

  it('runs the checks that read texts when only texts change', async () => {
    const texts = [
      'website/content/docs/tinfra/index.md',
      'docs/specification/TINFRA-SPECIFICATION.md',
      'openspec/specs/plan/spec.md',
      '.changeset/quiet-owls-sing.md',
      '.agents/skills/tinfra-docs/scripts/check-style.sh',
      '.coderabbit.yaml',
      'AGENTS.md',
    ];
    for (const path of texts) {
      expect(scope([path])).toBe('texts');
      expect(scope(['README.md', path])).toBe('texts');
      expect(scope([path, 'README.md'])).toBe('texts');
    }
  });

  it('runs full checks for unrecognized, mixed or empty changes', async () => {
    const changes = [
      [],
      ['packages/core/src/index.ts'],
      ['README.md', 'packages/core/src/index.ts'],
      ['docs/a.md', 'packages/core/src/index.ts'],
      ['packages/core/src/index.ts', 'docs/a.md'],
      ['packages/core/etc/index.api.md'],
      ['packages/x/README.md'],
      ['examples/kit/README.md'],
      ['tooling/external/README.md'],
      ['website/src/pages.test.ts'],
      ['.agents/skills/x/check_spec.js'],
      ['context7.json'],
      ['.github/workflows/ci.yml'],
      ['.github/pull_request_template.md'],
      ['tooling/architecture/src/validation/project-rules/ci-scope.sh'],
      ['README.md\npackages/core/src/index.ts'],
    ];
    for (const paths of changes) expect(scope(paths)).toBe('full');
  });

  it('runs full checks for a list cut short', async () => {
    expect(bash([resolve(rules, 'ci-scope.sh')], 'README.md\0packages/core/src/ind')).toBe('full');
    expect(bash([resolve(rules, 'ci-scope.sh')], 'docs/a.md')).toBe('full');
  });
});

/** A workflow run, as GitHub lists it. */
const run = (
  sha: string,
  repo = 'tinfra-dev/tinfra',
  pulls = [7],
  passed = ['integration', 'go-wasm package'],
) => ({
  passed,
  head_sha: sha,
  head_repository: { full_name: repo },
  pull_requests: pulls.map((number) => ({ number })),
});

const roots: string[] = [];

/** A repository to commit to, and the selection with a `gh` that answers the given workflow runs. */
async function pullRequest() {
  const root = await tempDir('tinfra-ci-green-');
  roots.push(root);
  await makeDirectory(join(root, 'bin'));
  await Bun.write(
    join(root, 'bin/gh'),
    [
      '#!/bin/sh',
      'case "$*" in',
      '*/jobs*) id="${2#*/runs/}"; cat "$GH_ROOT/jobs-${id%%/*}.json" ;;',
      '*) cat "$GH_ROOT/runs.json"; exit "$GH_EXIT" ;;',
      'esac',
      '',
    ].join('\n'),
  );
  await Bun.$`chmod +x ${join(root, 'bin/gh')}`;
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'ci',
    GIT_AUTHOR_EMAIL: 'ci@localhost',
    GIT_COMMITTER_NAME: 'ci',
    GIT_COMMITTER_EMAIL: 'ci@localhost',
  };
  const repo = join(root, 'repo');
  await makeDirectory(repo);
  const git = (...args: string[]) => Bun.$`git ${args}`.cwd(repo).env(env).text();
  await git('init', '--quiet');

  async function commit(files: Record<string, string>): Promise<string> {
    for (const [file, text] of Object.entries(files)) await Bun.write(join(repo, file), text);
    await git('add', '--all');
    await git('commit', '--quiet', '-m', 'change');
    return (await git('rev-parse', 'HEAD')).trim();
  }

  async function select(runs: ReturnType<typeof run>[], exit = 0, analyzer = 'false') {
    const listed = runs.map((entry, id) => ({ ...entry, id }));
    await Bun.write(join(root, 'runs.json'), JSON.stringify({ workflow_runs: listed }));
    for (const { id, passed } of listed) {
      const jobs = ['scope', 'browser', 'integration', 'go-wasm package'].map((name) => ({
        name,
        conclusion: name === 'scope' || passed.includes(name) ? 'success' : 'skipped',
      }));
      await Bun.write(join(root, `jobs-${id}.json`), JSON.stringify({ jobs }));
    }
    const result = Bun.spawnSync(
      ['bash', resolve(rules, 'ci-green-scope.sh'), resolve(rules, 'ci-scope.sh'), 'HEAD'],
      {
        cwd: repo,
        env: {
          ...env,
          PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}`,
          GH_ROOT: root,
          GH_EXIT: String(exit),
          REPO: 'tinfra-dev/tinfra',
          HEAD_REPO: 'tinfra-dev/tinfra',
          HEAD_REF: 'feature',
          PR: '7',
          GO_WASM: analyzer,
        },
      },
    );
    if (result.exitCode !== 0) throw new Error(result.stderr.toString());
    return result.stdout.toString().trim();
  }
  return { commit, select };
}

describe('ci-green-scope.sh', () => {
  afterEach(async () => {
    for (const root of roots.splice(0)) await removeTree(root);
  });

  it('selects texts when only texts changed since the last green commit of this PR', async () => {
    const { commit, select } = await pullRequest();
    const older = await commit({ 'packages/a.ts': '1' });
    const green = await commit({ 'packages/a.ts': '2' });
    await commit({ 'docs/a.md': 'a' });
    // The newest run of this PR wins; runs of a fork or of another PR on the same branch are not ours.
    const runs = [run(older, 'fork/tinfra'), run(older, 'tinfra-dev/tinfra', [8]), run(green)];
    expect(await select([...runs, run(older)])).toBe('texts');
    // GitHub does not always say which PR a run belongs to.
    expect(await select([run(green, 'tinfra-dev/tinfra', [])])).toBe('texts');
    await commit({ 'README.md': 'a' });
    expect(await select([run(green)])).toBe('texts');
    await commit({ 'packages/a.ts': '3' });
    expect(await select([run(green)])).toBe('full');
  });

  it('runs full checks without a usable green commit', async () => {
    const { commit, select } = await pullRequest();
    const green = await commit({ 'packages/a.ts': '1' });
    await commit({ 'docs/a.md': 'a' });
    expect(await select([])).toBe('full');
    expect(await select([run(green, 'fork/tinfra')])).toBe('full');
    expect(await select([run(green, 'tinfra-dev/tinfra', [8])])).toBe('full');
    for (const sha of ['HEAD~1', green.slice(0, 12), `${green}\n${green}`, '0'.repeat(40)])
      expect(await select([run(sha)])).toBe('full');
    expect(await select([run(green)], 1)).toBe('full');
  });

  it('ignores a green run that skipped the full checks', async () => {
    const { commit, select } = await pullRequest();
    const checked = await commit({ 'packages/a.ts': '1' });
    const short = await commit({ 'docs/a.md': 'a' });
    await commit({ 'docs/a.md': 'b' });
    const skipped = run(short, 'tinfra-dev/tinfra', [7], []);
    // Alone, as after a pull request changes its base branch, it proves nothing.
    expect(await select([skipped])).toBe('full');
    expect(await select([skipped, run(checked)])).toBe('texts');
    // The same for the Go analyzer, which has a scope of its own.
    const withoutGo = run(checked, 'tinfra-dev/tinfra', [7], ['integration']);
    expect(await select([withoutGo])).toBe('texts');
    expect(await select([withoutGo], 0, 'true')).toBe('full');
    expect(await select([run(checked)], 0, 'true')).toBe('texts');
  });

  it('runs full checks after reverting a CI change that had a green run', async () => {
    const { commit, select } = await pullRequest();
    await commit({ '.github/workflows/ci.yml': 'strict', 'packages/a.ts': '1' });
    const weakened = await commit({ '.github/workflows/ci.yml': 'weak' });
    await commit({ '.github/workflows/ci.yml': 'strict' });
    expect(await select([run(weakened)])).toBe('full');
    await commit({ 'docs/a.md': 'a' });
    expect(await select([run(weakened)])).toBe('full');
  });
});

describe('go-wasm-scope.sh', () => {
  it('runs for the analyzer, its loader, its packaging, CI or an unknown change', async () => {
    const changes = [
      [],
      ['packages/tinfra/analyzer/cmd/tinfra-go-discovery/main.go'],
      ['packages/tinfra/src/infrastructure/embedded/wasm.ts'],
      ['packages/tinfra/src/sources/go/helper/wasm/worker.ts'],
      ['packages/tinfra/src/protocols/contracts/http.ts'],
      ['tooling/distribution/src/build/go/wasm.ts'],
      ['tooling/distribution/src/consumer/go-wasm/smoke.ts'],
      ['tooling/distribution/src/components/recipe.ts'],
      ['bun.lock'],
      ['.github/workflows/ci.yml'],
      ['README.md', 'packages/tinfra/embedded.json'],
    ];
    for (const paths of changes) expect(goWasm(paths)).toBe('true');
  });

  it('skips changes that cannot reach the analyzer', async () => {
    const paths = [
      'packages/tinfra/src/infrastructure/components/cache/lock.ts',
      'packages/cli/src/commands/main.ts',
      'tooling/distribution/src/consumer/cold-consumer.ts',
      'packages/tinfra/package.json.md',
    ];
    expect(goWasm(paths)).toBe('false');
  });
});

describe('changeset-required.sh', () => {
  it('asks for a changeset when package code changes without one', async () => {
    expect(changeset([['M', 'packages/tinfra/src/runtime/sweep.ts']])).toBe('missing');
    expect(
      changeset([
        ['M', 'packages/cli/package.json'],
        ['M', 'README.md'],
      ]),
    ).toBe('missing');
    expect(changeset([['M', 'packages/tinfra/etc/tinfra.api.md']])).toBe('missing');
  });

  it('accepts package changes that add or edit a changeset', async () => {
    expect(
      changeset([
        ['M', 'packages/tinfra/src/index.ts'],
        ['A', '.changeset/sweep.md'],
      ]),
    ).toBe('ok');
    expect(
      changeset([
        ['M', 'packages/tinfra/src/index.ts'],
        ['M', '.changeset/sweep.md'],
      ]),
    ).toBe('ok');
  });

  it('does not count the changeset README as a changeset', async () => {
    expect(
      changeset([
        ['M', 'packages/tinfra/src/index.ts'],
        ['M', '.changeset/README.md'],
      ]),
    ).toBe('missing');
  });

  it('accepts a release pull request, which consumes changesets', async () => {
    const release = [
      ['M', 'packages/tinfra/package.json'],
      ['D', '.changeset/sweep.md'],
      ['M', 'CHANGELOG.md'],
    ] as const;
    expect(changeset(release)).toBe('ok');
  });

  it('needs no changeset for package READMEs, tests or changes outside the packages', async () => {
    const changes: (readonly [string, string])[][] = [
      [],
      [['M', 'packages/tinfra/README.md']],
      [['A', 'packages/tinfra/test/runtime/sweep.test.ts']],
      [['M', 'packages/tinfra/typetest/environment.ts']],
      [['M', 'packages/tinfra/src/runtime/sweep.test.ts']],
      [
        ['M', '.github/workflows/ci.yml'],
        ['M', 'tooling/distribution/README.md'],
        ['M', 'CHANGELOG.md'],
      ],
    ];
    for (const change of changes) expect(changeset(change)).toBe('ok');
  });
});

describe('breaking-bump.sh', () => {
  it('asks for a breaking bump when a report loses a declaration line', async () => {
    expect(breaking(removedDeclaration, '0.3.0')).toBe('missing');
    expect(breaking(removedDeclaration + changesetFile('patch'), '0.3.0')).toBe('missing');
  });

  it('accepts a minor before 1.0 and only a major from 1.0', async () => {
    expect(breaking(removedDeclaration + changesetFile('minor'), '0.3.0')).toBe('ok');
    expect(breaking(removedDeclaration + changesetFile('"minor"'), '0.3.0')).toBe('ok');
    expect(breaking(removedDeclaration + changesetFile('minor'), '1.2.0')).toBe('missing');
    expect(breaking(removedDeclaration + changesetFile('major'), '1.2.0')).toBe('ok');
  });

  it('ignores doc comments, additions and removals outside the reports', async () => {
    expect(breaking(report('-     * At most `limit` keys.\n+     * Every key.'), '0.3.0')).toBe(
      'ok',
    );
    expect(breaking(report('+    ttl(key: string): Promise<number>;'), '0.3.0')).toBe('ok');
    const deletedChangeset = `diff --git a/.changeset/x.md b/.changeset/x.md\ndeleted file mode 100644\n--- a/.changeset/x.md\n+++ /dev/null\n@@ -1,2 +0,0 @@\n----\n-'tinfra': minor\n`;
    expect(breaking(deletedChangeset, '0.3.0')).toBe('ok');
    expect(breaking('', '0.3.0')).toBe('ok');
  });

  it('does not count a declaration that only moves inside the report', async () => {
    const moved = report(
      '-    keys(pattern?: string): Promise<string[]>;\n-    ttl(key: string): Promise<number>;\n+    ttl(key: string): Promise<number>;\n+    keys(pattern?: string): Promise<string[]>;',
    );
    expect(breaking(moved, '0.3.0')).toBe('ok');
  });

  it('still counts a declaration that disappears while another one moves', async () => {
    const lost = report(
      '-    keys(pattern?: string): Promise<string[]>;\n-    ttl(key: string): Promise<number>;\n+    ttl(key: string): Promise<number>;',
    );
    expect(breaking(lost, '0.3.0')).toBe('missing');
  });

  it('counts a declaration that is added back only in another report', async () => {
    const elsewhere =
      report('-    ttl(key: string): Promise<number>;') +
      report('+    ttl(key: string): Promise<number>;').replaceAll('tinfra/etc', 'other/etc');
    expect(breaking(elsewhere, '0.3.0')).toBe('missing');
  });

  it('does not count the changeset README as a changeset', async () => {
    const readme = changesetFile('minor').replaceAll('.changeset/x.md', '.changeset/README.md');
    expect(breaking(removedDeclaration + readme, '0.3.0')).toBe('missing');
  });
});
