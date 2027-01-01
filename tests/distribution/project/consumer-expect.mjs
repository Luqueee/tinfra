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
  .start({ needs: ['other'] })
  .then((env) => env.close());
// A host starts a resource when a worker asks for it.
/** @param {typeof t} project */
async function hostUsingSim(project) {
  const host = await project.runtime.host(['sim']);
  const worker = await project.runtime.session(['sim'], { connection: host.connection });
  await worker.close();
  return host;
}
await (await hostUsingSim(t)).close({ failed: true });
assert.deepEqual(calls, []);

// When the session ends, an unused binding fails it by name, with the reason.
const host = await hostUsingSim(t);
await assert.rejects(
  () => host.close(),
  (error) =>
    error.code === 'expectation_failed' &&
    error.message ===
      'Binding "sim" was expected to be used during the session, but it was not: nothing reached it',
);
assert.deepEqual(calls, ['http://sim']);

// `start` wraps even a single unused binding in an `AggregateError`.
const lab = await t.start({ needs: ['sim'] });
await assert.rejects(
  () => lab.close(),
  (error) =>
    error instanceof AggregateError &&
    error.errors.length === 1 &&
    error.errors[0].code === 'expectation_failed',
);

// The deadline of the check is configurable and its value is validated before anything starts.
const slow = tinfra.bind('sim', external({ url: 'http://slow' }), {
  expect: { used: () => new Promise(() => {}), timeoutMs: 50 },
});
await assert.rejects(
  () => hostUsingSim(slow).then((started) => started.close()),
  (error) =>
    error.code === 'expectation_failed' &&
    error.cause.message === 'The check did not settle within 50 ms',
);
await assert.rejects(
  () =>
    tinfra
      .bind('bad', external({ url: 'u' }), { expect: { used: () => true, timeoutMs: 0 } })
      .runtime.host(['bad']),
  (error) =>
    error.code === 'invalid_binding' &&
    error.message ===
      'Binding "bad": expect.timeoutMs must be a positive integer number of milliseconds up to 2147483647, got 0',
);
