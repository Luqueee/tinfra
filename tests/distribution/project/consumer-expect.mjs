import assert from 'node:assert/strict';
import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';

const calls = [];
const t = tinfra.bind('sim', external({ url: 'http://sim' }), {
  expect: {
    used: (outputs) => {
      calls.push(outputs.url);
      return false;
    },
    reason: 'nothing reached it',
  },
});

// A binding that was not started is not checked.
await tinfra
  .bind('other', external({ url: 'o' }))
  .start(['other'])
  .then((env) => env[Symbol.asyncDispose]());
await t.host(['sim']).then((host) => host.close({ failed: true }));
assert.deepEqual(calls, []);

// When the session ends, an unused binding fails it by name, with the reason.
const host = await t.host(['sim']);
await assert.rejects(
  () => host.close(),
  (error) =>
    error.code === 'expectation_failed' &&
    error.message ===
      'Binding "sim" was expected to be used during the session, but it was not: nothing reached it',
);
assert.deepEqual(calls, ['http://sim']);

// The deadline of the check is configurable and its value is validated before anything starts.
const slow = tinfra.bind('slow', external({ url: 'http://slow' }), {
  expect: { used: () => new Promise(() => {}), timeoutMs: 50 },
});
await assert.rejects(
  () => slow.host(['slow']).then((started) => started.close()),
  (error) =>
    error.code === 'expectation_failed' &&
    error.cause.message === 'The check did not settle within 50 ms',
);
await assert.rejects(
  () =>
    tinfra
      .bind('bad', external({ url: 'u' }), { expect: { used: () => true, timeoutMs: 0 } })
      .host(['bad']),
  (error) =>
    error.code === 'invalid_binding' &&
    error.message ===
      'Binding "bad": expect.timeoutMs must be a positive integer number of milliseconds up to 2147483647, got 0',
);
