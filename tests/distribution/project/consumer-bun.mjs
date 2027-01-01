import assert from 'node:assert/strict';
import { bunTest } from 'tinfra/bun-test';

// `bun:test` only loads under Bun, so this script is not run by Node.
assert.deepEqual(Object.keys(bunTest).toSorted(), ['afterAll', 'connection', 'test']);
assert.equal(typeof bunTest.test, 'function');
assert.equal(typeof bunTest.afterAll, 'function');
assert.equal(typeof bunTest.connection, 'function');
