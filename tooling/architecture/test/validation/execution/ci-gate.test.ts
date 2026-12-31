import { join, resolve } from 'node:path';
import { describe, expect, it } from 'bun:test';

const root = resolve(import.meta.dir, '../../../../..');

interface Workflow {
  jobs: Record<string, unknown> & {
    gate: { name: string; if: string; needs: string[]; steps: { run: string }[] };
  };
}

function isWorkflow(value: unknown): value is Workflow {
  return typeof value === 'object' && value !== null && 'jobs' in value;
}

const workflow = Bun.YAML.parse(await Bun.file(join(root, '.github/workflows/ci.yml')).text());
if (!isWorkflow(workflow)) throw new Error('ci.yml has no jobs');
const { jobs } = workflow;
const [step, ...more] = jobs.gate.steps;
if (step === undefined || more.length > 0) throw new Error('gate must have exactly one step');
const { run } = step;

const checks = ['verify', 'browser', 'integration', 'analyzer', 'distribution'];
const wasm = ['go-wasm-package', 'go-wasm'];
const all = ['scope', ...checks, ...wasm];

/** `scope`, `go_wasm` and the jobs that they need besides `scope`. */
const combinations: [string, string, string[]][] = [
  ['full', 'true', [...checks, ...wasm]],
  ['full', 'false', checks],
  ['texts', 'true', ['verify']],
  ['texts', 'false', ['verify']],
  ['docs', 'true', []],
  ['docs', 'false', []],
  ['reused', 'true', wasm],
  ['reused', 'false', []],
];

type Results = Record<string, string>;

/** `success` for `scope` and the needed jobs, `skipped` for the rest. */
function results(needed: string[]): Results {
  return Object.fromEntries(
    all.map((job) => [job, job === 'scope' || needed.includes(job) ? 'success' : 'skipped']),
  );
}

const everything = results(all);

/** What `toJSON(needs)` gives the step: only `scope` has outputs. */
function needs(outputs: Record<string, string>, jobResults: Results): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(jobResults).map(([job, result]) => [
        job,
        { result, outputs: job === 'scope' ? outputs : {} },
      ]),
    ),
  );
}

/** Runs the step as GitHub runs a `shell: bash` step. */
function gate(input: string) {
  const result = Bun.spawnSync(['bash', '--noprofile', '--norc', '-eo', 'pipefail', '-c', run], {
    env: { ...Bun.env, NEEDS: input },
  });
  return { exitCode: result.exitCode, lines: result.stdout.toString().trim().split('\n') };
}

/** The changes of one job that the gate does not reject by name. */
function notRejected(
  outputs: Record<string, string>,
  base: Results,
  changed: string[],
  to: string[],
): string[] {
  return changed.flatMap((job) =>
    to
      .filter((result) => {
        const { exitCode, lines } = gate(needs(outputs, { ...base, [job]: result }));
        return exitCode !== 1 || !lines.includes(`${job}: ${result}`);
      })
      .map((result) => `${job}: ${result}`),
  );
}

describe('the gate job of ci.yml', () => {
  it.each(combinations)('passes scope %s, go_wasm %s', (scope, go_wasm, needed) => {
    const passed = { exitCode: 0, lines: ['passed'] };
    expect(gate(needs({ scope, go_wasm }, results(needed)))).toEqual(passed);
    expect(gate(needs({ scope, go_wasm }, everything))).toEqual(passed);
  });

  it.each(combinations)('needs every job of scope %s, go_wasm %s', (scope, go_wasm, needed) => {
    const changes = ['skipped', 'failure', 'cancelled'];
    const jobsNeeded = ['scope', ...needed];
    expect(notRejected({ scope, go_wasm }, results(needed), jobsNeeded, changes)).toEqual([]);
  });

  it.each(combinations)(
    'rejects a broken job that scope %s, go_wasm %s does not need',
    (scope, go_wasm, needed) => {
      const rest = all.filter((job) => job !== 'scope' && !needed.includes(job));
      const changes = ['failure', 'cancelled'];
      expect(notRejected({ scope, go_wasm }, results(needed), rest, changes)).toEqual([]);
    },
  );

  const docs = { scope: 'docs', go_wasm: 'false' };
  it.each([
    ['an unknown scope', needs({ ...docs, scope: 'some' }, everything)],
    ['an empty scope', needs({ ...docs, scope: '' }, everything)],
    ['no scope', needs({ go_wasm: 'false' }, everything)],
    ['an unknown go_wasm', needs({ ...docs, go_wasm: 'yes' }, everything)],
    ['an empty go_wasm', needs({ ...docs, go_wasm: '' }, everything)],
    ['no go_wasm', needs({ scope: 'docs' }, everything)],
    ['invalid JSON', '{'],
    ['an empty NEEDS', ''],
    ['no jobs', '{}'],
    ['a skipped job without a rule', needs(docs, { ...results([]), later: 'skipped' })],
    ['a scope job that failed early', needs({}, { ...results([]), scope: 'failure' })],
  ])('fails on %s', (_, input) => {
    const { exitCode, lines } = gate(input);
    expect(exitCode).not.toBe(0);
    expect(lines).not.toContain('passed');
  });

  it('runs always and waits for every job but the plan check', () => {
    const others = Object.keys(jobs).filter((job) => job !== 'gate' && job !== 'plan-check');
    expect(jobs.gate.needs.toSorted()).toEqual(others.toSorted());
    // A skipped required check counts as passed on GitHub.
    expect(jobs.gate.if).toBe('always()');
    expect(jobs.gate.name).toBe('gate');
  });
});
