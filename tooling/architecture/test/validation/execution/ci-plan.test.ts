import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { removeTree, tempDir } from '../policy-fixture';

const root = resolve(import.meta.dir, '../../../../..');
const rules = resolve(import.meta.dir, '../../../src/validation/project-rules');
const planScript = resolve(rules, 'ci-plan.sh');
const checkScript = resolve(rules, 'ci-plan-check.sh');

const all = [
  'static',
  'unit',
  'browser',
  'integration',
  'analyzer',
  'distribution',
  'components',
  'go-linux',
  'go-arm',
  'go-windows',
];
const src = ['static', 'unit', 'browser', 'integration', 'distribution'];

function run(args: string[], input: string): string {
  const result = Bun.spawnSync(['bash', ...args], { stdin: Buffer.from(input) });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString();
}

const nul = (paths: readonly string[]) => paths.map((path) => `${path}\0`).join('');
/** The plan as `[job or 'unknown', path]` pairs. */
const pairs = (output: string) =>
  output
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\t'));
const plan = (paths: readonly string[]) => pairs(run([planScript], nul(paths)));

const tracked = (...patterns: string[]) =>
  Bun.spawnSync(['git', 'ls-files', '-z', '--', ...patterns], { cwd: root })
    .stdout.toString()
    .split('\0')
    .filter(Boolean);

interface Step {
  name?: string;
  run?: string;
}
interface Job {
  name: string;
  steps: Step[];
  strategy?: { matrix: Record<string, unknown> & { include?: Record<string, string>[] } };
}
function isWorkflow(value: unknown): value is { jobs: Record<string, Job> } {
  return typeof value === 'object' && value !== null && 'jobs' in value;
}
async function ci(): Promise<Record<string, Job>> {
  const text = await Bun.file(join(root, '.github/workflows/ci.yml')).text();
  const workflow = Bun.YAML.parse(text);
  if (!isWorkflow(workflow)) throw new Error('ci.yml has no jobs');
  return workflow.jobs;
}

/** The names GitHub gives a job, one for each matrix combination. */
function jobNames({ name, strategy }: Job): string[] {
  if (!strategy) return [name];
  const { include = [], ...axes } = strategy.matrix;
  const combinations = Object.entries(axes).reduce<Record<string, string>[]>(
    (partial, [key, values]) =>
      partial.flatMap((one) => [values].flat().map((value) => ({ ...one, [key]: String(value) }))),
    [{}],
  );
  return [...combinations, ...include].map((one) =>
    name.replaceAll(/\$\{\{ matrix\.(\w+) \}\}/g, (_, key: string) => String(one[key])),
  );
}

describe('ci-plan.sh', () => {
  it.each<[string, string[]]>([
    ['README.md', ['static']],
    ['packages/kit/src/index.ts', src],
    ['packages/tinfra/src/sources/go/x.ts', [...src, 'go-linux']],
    ['packages/tinfra/src/sources/go/helper/x.ts', all],
    // `etc` and `typetest` below `src` are source folders, not reports.
    ['packages/kit/src/etc/x.ts', src],
    ['packages/kit/etc/kit.api.md', ['static']],
    ['packages/tinfra/test/protocols/clients/web-engines/a/b.test.tsx', ['static', 'browser']],
    ['.github/workflows/ci.yml', all],
    ['.github/CODEOWNERS', ['static']],
    ['tooling/distribution/src/workspaces/workspaces.ts', all],
    ['examples/kit/sample/x.ts', ['static', 'browser', 'integration', 'distribution']],
  ])('plans %s', (path, jobs) => {
    expect(plan([path])).toEqual(jobs.map((job) => [job, path]));
  });

  it('joins the jobs of mixed changes and names the first path that needs each', () => {
    const source = 'packages/tinfra/test/sources/ts/a.test.ts';
    expect(plan(['README.md', source, 'website/src/main.tsx', 'examples/http/x.ts'])).toEqual([
      ['static', 'README.md'],
      ['browser', 'examples/http/x.ts'],
      ['integration', source],
    ]);
  });

  it('needs every job for a path no rule covers', () => {
    expect(plan(['README.md', 'scripts/new.sh'])).toEqual([
      ['unknown', 'scripts/new.sh'],
      ['static', 'README.md'],
      ...all.slice(1).map((job) => [job, 'scripts/new.sh']),
    ]);
  });

  it('needs every job when there is no path or the list is cut short', () => {
    expect(plan([])).toEqual(all.map((job) => [job, 'no changed paths']));
    expect(pairs(run([planScript], 'README.md\0packages/ki'))).toEqual([
      ['static', 'README.md'],
      ...all.slice(1).map((job) => [job, 'input cut short']),
    ]);
    expect(pairs(run([planScript], 'README.md'))).toEqual(
      all.map((job) => [job, 'input cut short']),
    );
  });

  it('does not let a file name forge a line', () => {
    expect(plan(['docs/a\nunit\tb.md'])).toEqual([['static', 'docs/a?unit?b.md']]);
    expect(plan(['new\nstatic\tx'])).toEqual([
      ['unknown', 'new?static?x'],
      ...all.map((job) => [job, 'new?static?x']),
    ]);
  });
});

describe('ci-plan.sh and this repository', () => {
  it('covers every tracked file', () => {
    const unknown = plan(tracked())
      .filter(([job]) => job === 'unknown')
      .map(([, path]) => path);
    expect(unknown, 'add a rule to ci-plan.sh for these paths').toEqual([]);
  });

  it('gives every test file exactly the job that ci.yml runs it in', async () => {
    const jobs = await ci();
    const commands = (job: string) => jobs[job]?.steps.map((step) => step.run?.trim() ?? '') ?? [];
    const unit = commands('verify').find((command) => command.includes('--path-ignore-patterns'));
    const ignored = Array.from(
      unit?.matchAll(/--path-ignore-patterns '([^']+)'/g) ?? [],
      (match) => new Bun.Glob(String(match[1])),
    );
    // `bun test` takes its arguments as substrings of the test file paths.
    const filters = (job: string) =>
      commands(job)
        .filter((command) => command.startsWith('bun test '))
        .flatMap((command) => command.slice('bun test '.length).split(/\s+/))
        .filter((argument) => !argument.startsWith('-'));
    const browser = filters('browser');
    const integration = filters('integration');
    expect([ignored.length, browser.length, integration.length]).not.toContain(0);

    const files = tracked('*.test.ts', '*.test.tsx').filter(
      (file) => !file.startsWith('examples/'),
    );
    // One plan per file, each in a subshell: a `bash` per file would be too slow.
    const loop = 'while IFS= read -r -d "" f; do printf "%s\\0" "$f" | (. "$0"); echo; done';
    const plans = run(['-c', loop, planScript], nul(files)).split('\n\n');
    const wrong = files.flatMap((file, index) => {
      const owners = [
        'static',
        ...(ignored.some((glob) => glob.match(file)) ? [] : ['unit']),
        ...(browser.some((filter) => file.includes(filter)) ? ['browser'] : []),
        ...(integration.some((filter) => file.includes(filter)) ? ['integration'] : []),
      ].join(' ');
      // A file no rule covers fails here too: its plan has every job.
      const planned = pairs(plans[index] ?? '')
        .map(([job]) => job)
        .filter((job) => job !== 'unknown')
        .join(' ');
      return planned === owners ? [] : [`${file}: ci-plan.sh says "${planned}", CI "${owners}"`];
    });
    expect(wrong, 'ci-plan.sh and ci.yml disagree on who runs these tests').toEqual([]);
  });
});

/** A job of GitHub's job list, failed in `step`. */
const failed = (name: string, step?: string, conclusion = 'failure') => ({
  name,
  conclusion,
  steps: step
    ? [
        { name: 'Set up job', conclusion: 'success' },
        { name: step, conclusion },
      ]
    : [],
});

const list = (...jobs: object[]) => JSON.stringify({ jobs });

describe('ci-plan-check.sh', () => {
  let directory: string;
  beforeAll(async () => {
    directory = await tempDir('tinfra-ci-plan-');
  });
  afterAll(() => removeTree(directory));

  async function check(planned: string[] | null, input: string) {
    const file = join(directory, planned ? 'plan' : 'missing');
    if (planned) await Bun.write(file, planned.map((job) => `${job}\tpath\n`).join(''));
    const result = Bun.spawnSync(['bash', checkScript, file], { stdin: Buffer.from(input) });
    return {
      code: result.exitCode,
      lines: result.stdout.toString().split('\n').filter(Boolean),
      error: result.stderr.toString(),
    };
  }
  it('passes when every failure was planned and ignores what did not fail', async () => {
    const jobs = list(
      failed('verify', 'Run unit tests'),
      failed('go-wasm (windows-2025, Go 1.25.0 and 1.27.4)'),
      failed('scope'),
      failed('gate'),
      { name: 'browser', conclusion: 'success', steps: [] },
      { name: 'analyzer', conclusion: 'skipped' },
    );
    expect(await check(['static', 'unit', 'go-windows'], jobs)).toMatchObject({
      code: 0,
      lines: [],
    });
  });

  it('reports the failures that were not planned', async () => {
    const jobs = list(
      failed('verify', 'Run unit tests'),
      failed('verify', 'Run bun run verify:checks'),
      failed('integration', 'Run bun run build', 'cancelled'),
      failed('go-wasm package', 'Rehearse a component release (publishes nothing)'),
      failed('go-wasm package', 'Pack and verify tinfra'),
      failed('go-wasm (ubuntu-24.04, Go 1.25.0)'),
      failed('go-wasm (ubuntu-24.04-arm, Go 1.27.4)'),
    );
    expect(await check(['static'], jobs)).toMatchObject({
      code: 1,
      lines: [
        'verify / Run unit tests\tunit',
        'integration / Run bun run build\tintegration',
        'go-wasm package / Rehearse a component release (publishes nothing)\tcomponents',
        'go-wasm package / Pack and verify tinfra\tdistribution',
        'go-wasm (ubuntu-24.04, Go 1.25.0)\tgo-linux',
        'go-wasm (ubuntu-24.04-arm, Go 1.27.4)\tgo-arm',
      ],
    });
  });

  it('fails for a job it does not know, even with unknown paths in the plan', async () => {
    expect(await check(['unknown', ...all], list(failed('new job')))).toMatchObject({
      code: 1,
      lines: ['new job\tunknown'],
    });
  });

  it.each<[string, string[] | null, string]>([
    ['a missing plan', null, list()],
    ['an empty plan', [], list()],
    ['no job list', all, ''],
    ['cut JSON', all, '{"jobs": ['],
    ['JSON without jobs', all, '{}'],
  ])('does not pass with %s', async (_, planned, input) => {
    const result = await check(planned, input);
    expect(result.code).not.toBe(0);
    expect(result.error).not.toBe('');
  });

  it('has an owner for every job and named step of ci.yml', async () => {
    const jobs = Object.values(await ci());
    const ignored = ['scope', 'gate', 'plan check'];
    const names = jobs.flatMap(jobNames).filter((name) => !ignored.includes(name));
    const { lines } = await check(['none'], list(...names.map((name) => failed(name))));
    expect(lines).toHaveLength(names.length);
    expect(lines.filter((line) => line.endsWith('\tunknown'))).toEqual([]);

    // The checker tells these jobs apart by step name: a rename in ci.yml must not go unnoticed.
    const step = (command: string) =>
      jobs.flatMap((job) => job.steps).find((one) => one.run?.includes(command))?.name;
    const named = await check(
      ['none'],
      list(
        failed('verify', step('--path-ignore-patterns')),
        failed('go-wasm package', step('test:distribution:components')),
      ),
    );
    expect(named.lines.map((line) => line.split('\t')[1])).toEqual(['unit', 'components']);
  });
});
