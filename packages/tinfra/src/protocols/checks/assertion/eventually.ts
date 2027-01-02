import { Clock, Effect, Option } from 'effect';
import { TinfraError } from '../../../runtime/errors';
import { isDuration, maxTimerMs } from '../../../runtime/resources';
import { atEdge, brief } from '../errors';

export type AssertionResult = boolean | void | Promise<boolean | void>;

export interface EventuallyOptions {
  readonly timeoutMs: number;
  /** How long it must keep holding, sampled: nothing is known between two attempts. */
  readonly stableForMs?: number;
  readonly signal?: AbortSignal;
}

export type Assessment =
  | { readonly kind: 'held' }
  | { readonly kind: 'broke'; readonly said: string; readonly cause?: unknown }
  /** The callback is not an assertion, so the test is wrong. */
  | { readonly kind: 'invalid'; readonly said: string };

const POLL_MS = 25;

/** Awaits one assertion. Only `true` or nothing holds, and only `false` or a throw breaks it. */
export async function judgeAssertion(name: string, assertion: () => unknown): Promise<Assessment> {
  try {
    const got = await assertion();
    if (got === true || got === undefined) return { kind: 'held' };
    if (got === false) return { kind: 'broke', said: `${name} returned false` };
    const said = `${name} must return a boolean or nothing, and returned a ${typeof got}`;
    return { kind: 'invalid', said };
  } catch (error) {
    return { kind: 'broke', said: `${name} threw: ${brief(error, 8)}`, cause: error };
  }
}

export const assess = (name: string, assertion: () => unknown) =>
  Effect.promise(() => judgeAssertion(name, assertion));

const millis = Effect.map(Clock.monotonicTimeNanos, (nanos) => Number(nanos) / 1e6);

/** Samples one at a time until the assertion held long enough, or keeps the last failure. */
const sample = (
  assertion: () => unknown,
  { timeoutMs, stableForMs = 0 }: EventuallyOptions,
  last: { failure?: Extract<Assessment, { kind: 'broke' }> },
) =>
  Effect.gen(function* () {
    const start = yield* millis;
    let since: number | undefined;
    for (;;) {
      const began = yield* millis;
      const seen = yield* assess('the assertion', assertion);
      const ended = yield* millis;
      if (seen.kind === 'invalid') {
        return yield* Effect.fail(new TinfraError('scenario_failed', `${seen.said}.`));
      }
      // A success that arrives after the deadline is not one.
      if (ended - start > timeoutMs) return false;
      if (seen.kind === 'broke') [since, last.failure] = [undefined, seen];
      else if (stableForMs === 0 || (since !== undefined && began - since >= stableForMs)) {
        return true;
      } else since ??= ended;
      yield* Effect.sleep(POLL_MS);
    }
  });

function misconfigured({ timeoutMs, stableForMs = 0 }: EventuallyOptions): string | undefined {
  if (!isDuration(timeoutMs)) {
    return `\`timeoutMs\` must be a positive integer up to ${maxTimerMs}, not ${timeoutMs}.`;
  }
  if (Number.isInteger(stableForMs) && stableForMs >= 0 && stableForMs <= timeoutMs)
    return undefined;
  return `\`stableForMs\` must be an integer between 0 and \`timeoutMs\`, not ${stableForMs}.`;
}

export const eventuallyEffect = (assertion: () => unknown, options: EventuallyOptions) =>
  Effect.gen(function* () {
    const wrong = misconfigured(options);
    if (wrong) return yield* Effect.fail(new TinfraError('scenario_failed', wrong));
    const last: Parameters<typeof sample>[2] = {};
    const held = yield* Effect.timeoutOption(sample(assertion, options, last), options.timeoutMs);
    if (Option.isSome(held) && held.value) return undefined;
    const { timeoutMs, stableForMs } = options;
    const stable = stableForMs ? ` for ${stableForMs}ms in a row` : '';
    const why = last.failure ? ` Last failure: ${last.failure.said}` : '';
    const message = `check.eventually: the assertion did not hold${stable} within ${timeoutMs}ms.${why}`;
    // Anything can be thrown, so its presence says whether there is a cause.
    const { failure } = last;
    const causedBy = failure && 'cause' in failure ? { cause: failure.cause } : undefined;
    return yield* Effect.fail(new TinfraError('expectation_failed', message, causedBy));
  });

/**
 * Repeats an assertion until it holds, one attempt at a time. It never repeats an action: give it
 * only what observes.
 */
export async function eventually(
  assertion: () => AssertionResult,
  options: EventuallyOptions,
): Promise<void> {
  return atEdge(eventually, options.signal, eventuallyEffect(assertion, options));
}
