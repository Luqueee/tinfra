/** The outcome of one step of a {@link Sweep}. */
export interface SweepStep {
  /** The name the step was run with; names may repeat. */
  readonly name: string;
  /** `false` when the body threw or rejected. */
  readonly ok: boolean;
  /** What the body threw or rejected with, as thrown; present only when `ok` is `false`. */
  readonly error?: unknown;
}

/** Options of {@link sweep}. */
export interface SweepOptions {
  /** Where the lines go. Default: `console.log`, so they appear in the output of the test run. */
  readonly log?: (line: string) => void;
}

/**
 * Independent checks over one expensive scenario, run to the end so a single run shows every finding.
 *
 * @example
 * ```ts
 * const s = sweep();
 * await s.run('lists users', async () => expect(await users.list()).toHaveLength(2));
 * await s.run('rejects a bad token', async () => expect(await call('bad')).toBe(401));
 * s.finish();
 * ```
 */
export interface Sweep {
  /** The steps run so far, in order. */
  readonly steps: readonly SweepStep[];
  /**
   * Runs one named step and records its outcome; a thrown or rejected error is recorded, never rethrown.
   * Await each step before starting the next.
   */
  run(name: string, body: () => void | Promise<void>): Promise<void>;
  /**
   * Prints the summary and throws if any step failed: an `AggregateError` of the step errors (a non-`Error`
   * value is wrapped in an `Error`) whose message is `N of M steps failed: a; b`. It does not throw when every
   * step passed or none ran. Calling `run` afterwards is allowed; a later `finish` summarises all steps.
   */
  finish(): void;
}

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Creates a {@link Sweep}. Lines: `=== name` before a step, `PASS name` or `FAIL name: message` after it, and a
 * `SWEEP SUMMARY` at `finish()`.
 *
 * @example
 * ```ts
 * import { sweep, vitest } from 'tinfra/vitest';
 * import t from './tinfra.config';
 *
 * const test = t.test(vitest);
 * test('checks the stack', async ({ api }) => {
 *   const s = sweep();
 *   await s.run('health', async () => {
 *     if (!(await fetch(`${api.url}/health`)).ok) throw new Error('unhealthy');
 *   });
 *   s.finish();
 * });
 * ```
 */
export function sweep(options: SweepOptions = {}): Sweep {
  const log = options.log ?? ((line: string) => console.log(line));
  const steps: SweepStep[] = [];
  return {
    steps,
    async run(name, body) {
      log(`\n=== ${name}`);
      try {
        await body();
        steps.push({ name, ok: true });
        log(`PASS ${name}`);
      } catch (error) {
        steps.push({ name, ok: false, error });
        log(`FAIL ${name}: ${message(error).slice(0, 600)}`);
      }
    },
    finish() {
      log('\n===== SWEEP SUMMARY');
      for (const step of steps)
        log(
          step.ok
            ? `PASS  ${step.name}`
            : `FAIL  ${step.name}  ← ${message(step.error).slice(0, 300)}`,
        );
      const failed = steps.filter((step) => !step.ok);
      if (failed.length === 0) return;
      throw new AggregateError(
        failed.map((step) =>
          step.error instanceof Error ? step.error : new Error(String(step.error)),
        ),
        `${failed.length} of ${steps.length} steps failed: ${failed.map((step) => step.name).join('; ')}`,
      );
    },
  };
}
