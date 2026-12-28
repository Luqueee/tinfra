import { expectTypeOf } from 'vitest';
import { atOnce } from '../../../src';

// `run` and `read` receive what `given` returns.
const done = atOnce({
  given: (id) => ({ team: id }),
  run: {
    leave: (id, data) => {
      expectTypeOf(id).toEqualTypeOf<string>();
      expectTypeOf(data).toEqualTypeOf<{ team: string }>();
    },
    join: (_, data) => data.team,
  },
  read: (_, data) => {
    expectTypeOf(data).toEqualTypeOf<{ team: string }>();
  },
});
expectTypeOf(done).toEqualTypeOf<Promise<void>>();

// Also when it takes time.
await atOnce({
  given: async (id) => ({ team: id }),
  run: {
    leave: (_, data) => {
      expectTypeOf(data).toEqualTypeOf<{ team: string }>();
    },
    join: () => {},
  },
  read: (_, data) => {
    expectTypeOf(data).toEqualTypeOf<{ team: string }>();
  },
});

// Without `given`, there is nothing.
await atOnce({
  run: {
    leave: (_, data) => {
      expectTypeOf(data).toEqualTypeOf<undefined>();
    },
    join: () => {},
  },
  read: (_, data) => {
    expectTypeOf(data).toEqualTypeOf<undefined>();
  },
});

// @ts-expect-error -- there is nothing to compare without `read`.
void atOnce({ run: { leave: () => {}, join: () => {} } });
