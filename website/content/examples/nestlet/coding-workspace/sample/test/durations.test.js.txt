import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMilliseconds } from '../src/durations.js';

test('converts durations to milliseconds', () => {
  assert.deepEqual(toMilliseconds(['2s', '1m']), { '2s': 2000, '1m': 60000 });
});
