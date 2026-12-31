import assert from 'node:assert/strict';
import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';

// pipe passes the same description to the function once and returns its result.
const calls = [];
assert.equal(
  tinfra.pipe((self) => {
    calls.push(self);
    return 7;
  }),
  7,
);
assert.deepEqual(calls, [tinfra]);

// The chain builds the same project as the nested form and leaves the base untouched.
const base = tinfra.bind('db', external({ url: 'u' }));
const next = base.pipe((t) => t.bind('cache', external({ url: 'c' })));
assert.notEqual(next, base);
await using env = await next.start({ needs: ['db', 'cache'] });
assert.equal(env.values.db.url, 'u');
assert.equal(env.values.cache.url, 'c');
assert.throws(
  () =>
    base.pipe(() => {
      throw new Error('boom');
    }),
  /boom/,
);
