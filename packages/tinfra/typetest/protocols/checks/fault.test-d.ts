import { expectTypeOf } from 'vitest';
import type { Runner, RunnerTest } from '../../../src/runtime';
import type {
  ArmedFault,
  Budget,
  CheckContext,
  Fault,
  FaultArming,
  Injection,
} from '../../../src/protocols/checks';

// A fake fault: no network, no proxy, no protocol.
type Lost = { readonly upstreamStatus: number };
declare const armed: ArmedFault<Lost>;
const lost: Fault<Lost> = { arm: () => Promise.resolve(armed) };

// What the fault saw reaches the author's `verify` with its type.
async function campaign<Seen>(
  fault: Fault<Seen>,
  arming: FaultArming,
  verify: (seen: Seen) => void,
): Promise<readonly (Seen | 'incomplete')[]> {
  const scenario = await fault.arm(arming);
  const placed = await scenario.submit(0, () => Promise.resolve('order'));
  expectTypeOf(placed).toEqualTypeOf<string>();
  const { injections, found, uncovered } = scenario.report();
  await scenario.release();
  for (const single of found ?? []) void campaign(single, arming, verify);
  if (uncovered) return ['incomplete'];
  return injections.map((injection) => {
    if (injection.submission === 'unproven') return 'incomplete';
    verify(injection.seen);
    return injection.seen;
  });
}

// A fake runner of another package: it needs nothing but the public port.
const declare: RunnerTest<object> = (_name, _options, body) =>
  body({ signal: AbortSignal.timeout(1000) });
export const external: Runner = {
  test: Object.assign(declare, { skip: declare, only: declare }),
  afterAll: () => {},
  connection: () => undefined,
};

// All a check takes from a runner is the signal of the test, which not every runner has.
declare const budget: Budget;
external.test('the retry is not charged twice', {}, async (test) => {
  const signal = test?.signal ?? AbortSignal.timeout(budget.timeoutMs ?? 1000);
  const context: CheckContext = { id: 'a1', signal };
  let left = budget.maxInjections ?? 1;
  await campaign(lost, { ...context, admit: () => left-- > 0 }, (seen) => {
    expectTypeOf(seen).toEqualTypeOf<Lost>();
  });
});

export const rejected: readonly Injection[] = [
  // @ts-expect-error -- cutting a submission's connection names the submission
  { label: 'loseReply billing POST /invoices', seen: 1, effect: 'cut', submission: 'unproven' },
  // @ts-expect-error -- attribution is stated, never left out
  { label: 'latency billing', seen: 1, effect: 'held' },
  // @ts-expect-error -- the effects are closed
  { label: 'latency billing', seen: 1, effect: 'maybe', submission: 0 },
];

// @ts-expect-error -- arming needs the budget: a fault never counts for itself
void lost.arm({ id: 'a1', signal: AbortSignal.timeout(1000) });
// @ts-expect-error -- durations only: a budget carries no clock time
export const clock: Budget = { deadline: Date.now() };
