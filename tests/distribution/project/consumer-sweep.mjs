import assert from 'node:assert/strict';
import { check } from 'tinfra/checks';

// A sweep runs every step and rejects once, at the end.
const ran = [];
await assert.rejects(
  check.sweep(async (step) => {
    await step('fails', () => {
      throw new Error('nope');
    });
    await step('passes', () => {
      ran.push('passes');
    });
  }),
  /1 of 2 steps failed\n {2}step "fails" threw: nope/,
);
assert.deepEqual(ran, ['passes']);
