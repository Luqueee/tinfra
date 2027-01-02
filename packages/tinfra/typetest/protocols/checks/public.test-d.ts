import { expectTypeOf } from 'vitest';
import { check } from '../../../src/protocols/checks/public';
import type { CheckReport, WithData } from '../../../src/protocols/checks/public';
import type { Fault } from '../../../src/protocols';

declare const faults: Fault<{ readonly path: string }>;
const signal = AbortSignal.timeout(1000);
const verify = () => true;

// `data` is what `given` returns, else the input, else `undefined`; sync or async.
void check.idempotency({
  run: ({ data }) => expectTypeOf(data).toEqualTypeOf<undefined>(),
  verify: (context) => {
    expectTypeOf(context).not.toHaveProperty('state');
    return true;
  },
});
void check.idempotency({ input: 1, run: ({ data }) => data.toFixed(), verify });
void check.resilience({
  faults,
  input: 1,
  given: ({ input }) => ({ total: input }),
  run: ({ data }) => data.total,
  read: async ({ data }) => [data.total],
  verify: ({ result, state, fault }) => {
    expectTypeOf(result).toEqualTypeOf<number>();
    expectTypeOf(state).toEqualTypeOf<number[]>();
    expectTypeOf(fault).toEqualTypeOf<{ readonly path: string } | undefined>();
  },
});
void check.resilience({
  faults,
  input: 1,
  given: async ({ input }) => ({ total: input }),
  run: async ({ data }) => data.total,
  read: ({ data }) => data.total,
  vary: { count: 3, seed: 1 },
  verify: ({ result, state }) => result === state,
});

// One object spread into two checks.
const shared = {
  given: async ({ id, input }: { id: string; input: number }) => ({ key: id, total: input }),
  run: ({ data }: WithData<{ key: string; total: number }>) => data.total,
  read: async ({ data }: WithData<{ key: string; total: number }>) => data.key,
  signal,
};
const once = check.idempotency({
  ...shared,
  input: 1,
  verify: ({ state }) => expectTypeOf(state).toEqualTypeOf<string>(),
});
expectTypeOf(once).toEqualTypeOf<Promise<CheckReport>>();
void check.resilience({
  ...shared,
  faults,
  cases: { small: 1, large: 2 },
  verify: ({ state }) => expectTypeOf(state).toEqualTypeOf<string>(),
});

// Readonly cases whose literals differ.
const cases = { small: { totalCents: 4200 }, large: { totalCents: 99900 } } as const;
void check.idempotency({
  cases,
  given: ({ input }) => input.totalCents,
  run: ({ data }) => expectTypeOf(data).toEqualTypeOf<4200 | 99900>(),
  verify,
});
void check.idempotency({
  cases,
  run: ({ data }) => data.totalCents,
  verify,
});

// @ts-expect-error -- input variation belongs to `resilience`.
void check.idempotency({ run: () => 1, verify, vary: { count: 1, seed: 1 } });
// @ts-expect-error -- only Tinfra sets limits.
void check.idempotency({ run: () => 1, verify, limits: [] });
// @ts-expect-error -- a seed is required.
void check.resilience({ faults, run: () => 1, verify, vary: { count: 1 } });
expectTypeOf(check).not.toHaveProperty('concurrency');

await check.sweep(async (step) => {
  await step('one', async () => {});
});
await check.eventually(() => true, { timeoutMs: 100 });
