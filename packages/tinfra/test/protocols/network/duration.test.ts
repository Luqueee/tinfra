import { Clock, Effect } from 'effect';
import { expect, it } from 'vitest';
import { survive } from '../../../src/protocols/network/survives';
import { Wire } from '../../../src/protocols/network/wire';

/** The real clock, except that the test says what the monotonic time is. */
const clockAt = (real: Clock.Clock, now: () => bigint): Clock.Clock => ({
  currentTimeMillisUnsafe: () => real.currentTimeMillisUnsafe(),
  currentTimeMillis: real.currentTimeMillis,
  currentTimeNanosUnsafe: () => real.currentTimeNanosUnsafe(),
  currentTimeNanos: real.currentTimeNanos,
  monotonicTimeNanosUnsafe: now,
  monotonicTimeNanos: Effect.sync(now),
  sleep: (duration) => real.sleep(duration),
});

it.each([
  [1_500_000_000n, 1500],
  [1_500_400_000n, 1500],
  [1_500_600_000n, 1501],
])('reports %s ns as %i ms, and writes it in seconds', async (took, durationMs) => {
  let now = 0n;
  const real = await Effect.runPromise(Clock.clockWith(Effect.succeed));
  const run = () => {
    now = took;
  };
  const script = { run, check: () => {}, changes: 0, patience: 20 };
  const report = await Effect.runPromise(
    survive(new Wire(), script, []).pipe(
      Effect.provideService(
        Clock.Clock,
        clockAt(real, () => now),
      ),
    ),
  );
  expect(report.durationMs).toBe(durationMs);
  expect(String(report)).toContain('  1.5s\n');
});
