import { concurrency } from '../../../src/protocols/checks';

void concurrency({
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
});
