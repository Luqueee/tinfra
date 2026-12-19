import { expect, test } from 'vitest';
import { combineFailures, discard } from '../../../src/core/port';

test('keeps the original failure when its cleanup succeeds', async () => {
  const error = new Error('start failed');

  expect(await discard(error, async () => {}, 'both failed')).toBe(error);
});

test('reports the original failure first when its cleanup fails too', async () => {
  const primary = new Error('start failed');
  const cleanup = new Error('cleanup failed');

  const failure = await discard(primary, () => Promise.reject(cleanup), 'both failed');

  expect(failure).toBeInstanceOf(AggregateError);
  if (!(failure instanceof AggregateError)) return;
  expect(failure.message).toBe('both failed');
  expect(failure.errors).toEqual([primary, cleanup]);
  expect(combineFailures(primary, cleanup, 'x').errors).toEqual([primary, cleanup]);
});
