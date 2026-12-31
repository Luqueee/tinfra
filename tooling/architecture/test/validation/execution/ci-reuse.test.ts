import { delimiter, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import { makeDirectory, removeTree, tempDir } from '../policy-fixture';

const root = resolve(import.meta.dir, '../../../../..');
const script = resolve(import.meta.dir, '../../../src/validation/project-rules/ci-reuse.sh');
const tree = '0123456789abcdef0123456789abcdef01234567';
const ordinary = 'packages/kit/src/index.ts';

const required = ['verify', 'browser', 'integration', 'analyzer', 'distribution'];
const wasmPackage = 'go-wasm package';
const wasmLinux = 'go-wasm (ubuntu-24.04, Go 1.27.4)';
const wasmWindows = 'go-wasm (windows-2025, Go 1.25.0 and 1.27.4)';
/** GitHub lists a skipped matrix job once, with its name not expanded. */
const wasmSkipped = 'go-wasm (${{ matrix.os }}, Go ${{ matrix.go }})';

const success = (names: string[]) => Object.fromEntries(names.map((name) => [name, 'success']));
const complete = success(['scope', ...required, wasmPackage, wasmLinux, wasmWindows]);
const withoutWasm = {
  ...success(['scope', ...required]),
  [wasmPackage]: 'skipped',
  [wasmSkipped]: 'skipped',
};

/** A pull request run and the artifact it uploaded; the defaults pass everything. */
interface Candidate {
  id?: number;
  artifact?: { name?: string; expired?: boolean; head_repository_id?: number };
  run?: { path?: string; event?: string; status?: string; conclusion?: string };
  jobs?: Record<string, string>;
}

interface Push {
  candidates?: Candidate[];
  paths?: string[];
  input?: string;
  args?: string[];
  /** Replaces the answer of one request; `null` makes the request fail. */
  answers?: Record<string, string | null>;
  exit?: number;
}

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(removeTree));
});

function responses(candidates: Candidate[]): Record<string, string> {
  const artifacts: unknown[] = [];
  const files: Record<string, string> = {};
  for (const [index, { id = index + 1, artifact, run, jobs = complete }] of candidates.entries()) {
    const {
      name = `tested-tree-${tree}`,
      expired = false,
      head_repository_id = 1,
    } = artifact ?? {};
    const workflow_run = { id, repository_id: 1, head_repository_id, head_sha: tree };
    artifacts.push({ name, expired, workflow_run });
    files[`run-${id}`] = JSON.stringify({
      path: '.github/workflows/ci.yml',
      event: 'pull_request',
      status: 'completed',
      conclusion: 'success',
      ...run,
    });
    files[`jobs-${id}`] = JSON.stringify({
      jobs: Object.entries(jobs).map(([job, conclusion]) => ({ name: job, conclusion })),
    });
  }
  return { ...files, artifacts: JSON.stringify({ artifacts }) };
}

/** A directory with the answers, one a file, and a `gh` in `bin` that reads them. */
async function fakeGh(answers: Record<string, string | null>): Promise<string> {
  const directory = await tempDir('tinfra-ci-reuse-');
  roots.push(directory);
  await makeDirectory(join(directory, 'bin'));
  await Bun.write(
    join(directory, 'bin/gh'),
    [
      '#!/bin/sh',
      'repo=repos/tinfra-dev/tinfra/actions',
      'case "$2" in',
      '"$repo/artifacts?name=tested-tree-$TREE&per_page=100") file=artifacts ;;',
      '"$repo"/runs/*/jobs?per_page=100) id=${2#*/runs/}; file=jobs-${id%%/*} ;;',
      '"$repo"/runs/*) file=run-${2##*/} ;;',
      '*) exit 1 ;;',
      'esac',
      'cat "$GH_ROOT/$file" && exit "$GH_EXIT"',
      '',
    ].join('\n'),
  );
  await Bun.$`chmod +x ${join(directory, 'bin/gh')}`;
  for (const [file, text] of Object.entries(answers))
    if (text !== null) await Bun.write(join(directory, file), text);
  return directory;
}

async function reuse(push: Push = {}): Promise<string> {
  const { candidates = [{}], paths = [ordinary], args = [tree], answers, exit = 0 } = push;
  const directory = await fakeGh({ ...responses(candidates), ...answers });
  const result = Bun.spawnSync(['bash', script, ...args], {
    stdin: Buffer.from(push.input ?? paths.map((path) => `${path}\0`).join('')),
    env: {
      ...process.env,
      PATH: `${join(directory, 'bin')}${delimiter}${process.env.PATH}`,
      GH_ROOT: directory,
      GH_EXIT: String(exit),
      TREE: args[0] ?? tree,
      REPO: 'tinfra-dev/tinfra',
    },
  });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString();
}

describe('ci-reuse.sh jobs', () => {
  it('reuses everything from a run that passed every job', async () => {
    expect(await reuse()).toBe('all\n');
  });

  it('reuses the checks from a run that skipped the go-wasm jobs', async () => {
    expect(await reuse({ candidates: [{ jobs: withoutWasm }] })).toBe('checks\n');
  });

  it('reuses nothing from a run for texts, which only verified', async () => {
    const jobs = { ...complete, ...Object.fromEntries(required.map((job) => [job, 'skipped'])) };
    jobs.verify = 'success';
    expect(await reuse({ candidates: [{ jobs }] })).toBe('none\n');
  });

  it.each(required)('reuses nothing when %s did not succeed', async (job) => {
    for (const conclusion of ['failure', 'cancelled', 'skipped'])
      expect(await reuse({ candidates: [{ jobs: { ...complete, [job]: conclusion } }] })).toBe(
        'none\n',
      );
    const { [job]: _, ...missing } = complete;
    expect(await reuse({ candidates: [{ jobs: missing }] })).toBe('none\n');
  });

  it.each<[string, Record<string, string>]>([
    ['one go-wasm job failed', { ...complete, [wasmWindows]: 'failure' }],
    ['the go-wasm package failed', { ...complete, [wasmPackage]: 'failure' }],
    ['no go-wasm job is listed', success([...required, wasmPackage])],
  ])('does not reuse the go-wasm jobs when %s', async (_, jobs) => {
    expect(await reuse({ candidates: [{ jobs }] })).toBe('checks\n');
  });
});

describe('ci-reuse.sh runs', () => {
  it.each<[string, Candidate]>([
    ['an artifact of a fork', { artifact: { head_repository_id: 2 } }],
    ['an expired artifact', { artifact: { expired: true } }],
    ['an artifact with another name', { artifact: { name: `tested-tree-${'f'.repeat(40)}` } }],
    ['another workflow', { run: { path: '.github/workflows/other.yml' } }],
    ['another event', { run: { event: 'push' } }],
    ['a run in progress', { run: { status: 'in_progress' } }],
    ['a failed run', { run: { conclusion: 'failure' } }],
  ])('rejects %s', async (_, candidate) => {
    expect(await reuse({ candidates: [candidate] })).toBe('none\n');
    expect(await reuse({ candidates: [candidate, {}] })).toBe('all\n');
  });

  it('takes the best answer of all runs', async () => {
    const partial = { jobs: withoutWasm };
    expect(await reuse({ candidates: [partial, {}] })).toBe('all\n');
    expect(await reuse({ candidates: [{}, partial] })).toBe('all\n');
    expect(await reuse({ candidates: [partial, { run: { event: 'push' } }] })).toBe('checks\n');
  });

  it.each(['run-1', 'jobs-1'])('ignores a run whose %s request fails', async (request) => {
    for (const answer of [null, 'not json', '']) {
      const answers = { [request]: answer };
      expect(await reuse({ answers })).toBe('none\n');
      expect(await reuse({ candidates: [{}, {}], answers })).toBe('all\n');
    }
  });

  it('reuses nothing when the artifacts cannot be listed', async () => {
    for (const artifacts of [null, 'not json', '', '{"message":"Not Found"}', '{"artifacts":[]}'])
      expect(await reuse({ answers: { artifacts } })).toBe('none\n');
  });

  it('reuses nothing when gh fails, whatever it printed', async () => {
    expect(await reuse({ exit: 1 })).toBe('none\n');
  });
});

describe('ci-reuse.sh input', () => {
  it.each<[string[]]>([[[]], [['abc']], [[tree.toUpperCase()]], [[`${tree}0`]], [[tree, tree]]])(
    'reuses nothing for the arguments %j',
    async (args) => {
      const artifact = { name: `tested-tree-${args[0] ?? tree}` };
      expect(await reuse({ args, candidates: [{ artifact }] })).toBe('none\n');
    },
  );

  it.each(['', ordinary, `${ordinary}\0docs/a`])(
    'reuses nothing for an empty or cut short list %j',
    async (input) => {
      expect(await reuse({ input })).toBe('none\n');
    },
  );

  it.each([
    '.github/workflows/ci.yml',
    '.github/CODEOWNERS',
    'tooling/architecture/src/validation/project-rules/ci-reuse.sh',
    'go.mod',
    'go.sum',
    'packages/tinfra/analyzer/go.mod',
    'packages/tinfra/analyzer/go.sum',
  ])('runs everything again when %s changes', async (path) => {
    for (const paths of [[path], [path, ordinary], [ordinary, path]])
      expect(await reuse({ paths })).toBe('none\n');
  });

  it('does not block paths that only look like those', async () => {
    const paths = [
      'docs/go.md',
      'packages/x/src/go.sum.ts',
      'packages/x/go.mod.tmpl',
      'packages/x/cargo.mod',
      '.github.md',
      'docs/.github/a.yml',
      'tooling/architecture/src/validation/project-rules/execution.ts',
      '.agents/skills/x/check.sh',
    ];
    expect(await reuse({ paths })).toBe('all\n');
  });
});

interface Job {
  name: string;
  strategy?: unknown;
}
function isWorkflow(value: unknown): value is { jobs: Record<string, Job> } {
  return typeof value === 'object' && value !== null && 'jobs' in value;
}

describe('ci.yml', () => {
  it('still has every job ci-reuse.sh reads', async () => {
    const workflow = Bun.YAML.parse(await Bun.file(join(root, '.github/workflows/ci.yml')).text());
    if (!isWorkflow(workflow)) throw new Error('ci.yml has no jobs');
    const jobs = Object.values(workflow.jobs);
    // A matrix would add its values to the name GitHub reports.
    const single = jobs.filter((job) => !job.strategy).map((job) => job.name);
    for (const name of [...required, wasmPackage]) expect(single).toContain(name);
    expect(jobs.filter((job) => job.name.startsWith('go-wasm ('))).toHaveLength(1);
  });
});
