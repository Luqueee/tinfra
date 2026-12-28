import { resolve } from 'node:path';
import { describe, expect, it } from 'bun:test';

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

  it('runs full checks for unrecognized, mixed or empty changes', async () => {
    const changes = [
      [],
      ['packages/core/src/index.ts'],
      ['README.md', 'packages/core/src/index.ts'],
      ['AGENTS.md'],
      ['docs/specification/TINFRA-SPECIFICATION.md'],
      ['docs/decisions/0001-engineering-foundation.md'],
      ['packages/core/etc/index.api.md'],
      ['packages/adapters/http/README.md'],
      ['.github/workflows/ci.yml'],
      ['tooling/architecture/src/validation/project-rules/ci-scope.sh'],
      ['README.md\npackages/core/src/index.ts'],
    ];
    for (const paths of changes) expect(scope(paths)).toBe('full');
  });
});

describe('go-wasm-scope.sh', () => {
  it('runs for the analyzer, its loader, its packaging, CI or an unknown change', async () => {
    const changes = [
      [],
      ['packages/tinfra/analyzer/cmd/tinfra-go-discovery/main.go'],
      ['packages/tinfra/src/infrastructure/embedded/wasm.ts'],
      ['packages/tinfra/src/sources/go/helper/wasm/worker.ts'],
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
