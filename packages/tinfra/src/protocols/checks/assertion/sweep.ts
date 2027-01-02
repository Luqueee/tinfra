import { Effect } from 'effect';
import { atEdge, brief, CheckError } from '../errors';
import type { CheckReport, ScenarioResult } from '../errors';
import { judgeAssertion } from './eventually';
import type { Assessment } from './eventually';

/**
 * Runs one step now. It fails by throwing or by returning anything but `true` or nothing. Its
 * failure is kept for the end, so the steps that follow run too.
 */
export type Step = (name: string, run: () => unknown) => Promise<void>;

interface Done {
  readonly name: string;
  result: ScenarioResult;
  failure?: Exclude<Assessment, { kind: 'held' }>;
}

/** Every step, also one that started while the others were waited for, and what the body threw. */
async function played(body: (step: Step) => unknown) {
  const steps: Done[] = [];
  const running: Promise<void>[] = [];
  let open = true;
  const step: Step = (name, run) => {
    if (!open) return Promise.reject(new TypeError(`The sweep is over: "${name}" did not run`));
    const done: Done = { name, result: 'passed' };
    steps.push(done);
    const ran = judgeAssertion(`step "${name}"`, run).then((failure) => {
      if (failure.kind !== 'held') Object.assign(done, { result: 'failed', failure });
    });
    running.push(ran);
    return ran;
  };
  let outside: { readonly error: unknown } | undefined;
  try {
    await body(step);
  } catch (error) {
    outside = { error };
  }
  for (const one of running) await one;
  open = false;
  return { steps, outside };
}

/** What a sweep proves: every step that ran passed, and at least one ran. */
function concluded({ steps, outside }: Awaited<ReturnType<typeof played>>, elapsedMs: number) {
  const scenarios = steps.map(({ name, result }) => ({ name, result }));
  const evidence = { scenarios, injections: 0, excused: [], elapsedMs };
  const failed = steps.filter(({ result }) => result === 'failed');
  if (failed.length === 0 && !outside) {
    if (steps.length > 0) return Effect.succeed<CheckReport>({ ...evidence, verdict: 'passed' });
    const reason = 'no step ran, so nothing was checked';
    const report = { ...evidence, verdict: 'incomplete' as const, reason };
    const message = `check.sweep is incomplete: ${reason}`;
    return Effect.fail(new CheckError(report, message, { cleanup: [], traces: [] }));
  }
  return Effect.fail(broken(evidence, failed, outside));
}

function broken(
  evidence: Omit<CheckReport, 'verdict' | 'violations' | 'reason'>,
  failed: readonly Done[],
  outside: { readonly error: unknown } | undefined,
) {
  const violations = [
    ...failed.map(({ name }) => ({ scenario: name, stage: 'step' })),
    ...(outside ? [{ stage: 'body' }] : []),
  ];
  const report = { ...evidence, verdict: 'failed' as const, violations };
  const lines = [
    `check.sweep failed: ${failed.length} of ${evidence.scenarios.length} steps failed`,
    ...failed.map(({ failure }) => `  ${failure?.said}`),
    ...(outside ? [`  outside the steps: ${brief(outside.error, 8)}`] : []),
  ];
  // A step that returned `false` threw nothing.
  const thrown = failed.flatMap(({ failure }) =>
    failure && 'cause' in failure ? [failure.cause] : [],
  );
  const errors = outside ? [...thrown, outside.error] : thrown;
  const cause = errors.length === 1 ? errors[0] : new AggregateError(errors);
  const options = errors.length === 0 ? undefined : { cause };
  return new CheckError(report, lines.join('\n'), { cleanup: [], traces: [] }, options);
}

/**
 * Runs every step of `body`, also after one failed, and rejects once at the end naming each failed
 * step.
 */
export function sweep(body: (step: Step) => unknown): Promise<CheckReport> {
  const effect = Effect.gen(function* () {
    const began = performance.now();
    const done = yield* Effect.promise(() => played(body));
    return yield* concluded(done, Math.round(performance.now() - began));
  });
  return atEdge(sweep, undefined, effect);
}
