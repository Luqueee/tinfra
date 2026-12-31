import { expectTypeOf } from 'vitest';
import { idempotency, resilience } from '../../../src/protocols/checks';
import type {
  AssertionResult,
  Fault,
  ResilienceScenario,
  TransportError,
} from '../../../src/protocols/checks';

declare const route: Fault<{ readonly path: string }>;

const invoice = {
  cases: { small: { totalCents: 4200 } },
  given: async ({ id, input }: { id: string; input: { totalCents: number } }) => ({
    key: id,
    total: input.totalCents,
  }),
  run: async () => new Response(),
  read: () => [{ id: 1 }],
};

void idempotency({
  ...invoice,
  run: ({ data, signal }) => {
    expectTypeOf(data).toEqualTypeOf<{ key: string; total: number }>();
    expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
    return data.total;
  },
  faults: route,
  verify: (context) => {
    expectTypeOf(context.state).toEqualTypeOf<{ id: number }[]>();
    expectTypeOf(context.fault).toEqualTypeOf<{ readonly path: string } | undefined>();
    if (context.mode === 'single') {
      expectTypeOf(context.results).toEqualTypeOf<readonly [number]>();
    } else {
      expectTypeOf(context.results).toEqualTypeOf<readonly [number, number]>();
    }
  },
});

void resilience({
  ...invoice,
  faults: route,
  retryOnce: (attempt) => {
    expectTypeOf(attempt.state).toEqualTypeOf<{ id: number }[]>();
    // Without a response there is no result, until the attempt says it is a response.
    expectTypeOf(attempt).not.toHaveProperty('result');
    if (attempt.kind === 'transport') {
      expectTypeOf(attempt.error).toEqualTypeOf<TransportError>();
      return attempt.error.code === 'timeout';
    }
    return attempt.result.status >= 502;
  },
  verify: ({ attempts, result, state }) => {
    expectTypeOf(result).toEqualTypeOf<Response>();
    expectTypeOf(state).toEqualTypeOf<{ id: number }[]>();
    expectTypeOf(attempts.length).toEqualTypeOf<1 | 2>();
  },
});

type Plain = ResilienceScenario<number, number, number, number, number>;
// A resilience check needs a fault, and only a boolean authorizes a replay.
expectTypeOf<Omit<Plain, 'faults'>>().not.toExtend<Plain>();
expectTypeOf<() => string>().not.toExtend<NonNullable<Plain['retryOnce']>>();
// A verdict is a boolean or nothing.
expectTypeOf<string>().not.toExtend<AssertionResult>();
