import { check } from '../../../src/protocols/checks/public';

void check.concurrency({
  cases: { one: 1 },
  given: ({ input }) => ({ team: input }),
  run: {
    small: ({ data }) => data.team,
    large: async () => 'large' as const,
  },
  read: ({ results, data }) => {
    const small: number = results.small;
    const large: 'large' = results.large;
    // @ts-expect-error there is no operation with that name
    const other: unknown = results.other;
    return [small, large, data.team, other];
  },
  verify: ({ results, state }) => {
    const large: 'large' = results.large;
    // @ts-expect-error there is no operation with that name
    const other: unknown = results.other;
    return state.length === results.small && large === 'large' && other === undefined;
  },
});

// `cases`, `given` and `input` may be left out.
void check.concurrency({ run: { a: () => 1, b: () => 2 }, read: () => 1 });
void check.concurrency({
  input: 'x',
  run: {
    a: ({ data }) => data.toUpperCase(),
    b: () => 2,
  },
  read: () => 1,
});
// @ts-expect-error -- there is nothing to compare without `read`.
void check.concurrency({ run: { a: () => 1, b: () => 2 } });
// @ts-expect-error -- only Tinfra sets limits.
void check.concurrency({ run: { a: () => 1, b: () => 2 }, read: () => 1, limits: [] });
