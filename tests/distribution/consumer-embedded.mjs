import assert from 'node:assert/strict';
import { rename } from 'node:fs/promises';

// With the embedded output hidden, importing and creating handles must succeed: neither reads it.
const dist = new URL('./', import.meta.resolve('tinfra-embedded-fixture'));
const output = new URL('embedded', dist);
const hidden = new URL('embedded-hidden', dist);
await rename(output, hidden);
/** @param {typeof import('../../packages/tinfra/src/infrastructure/embedded')} module */
const typed = (module) => module;
const { embedded, EmbeddedError } = await import('tinfra-embedded-fixture').then(typed);
const nested = await import('tinfra-embedded-fixture/nested/deep').then(typed);
const assets = embedded();
const greeting = assets.file('greeting');
const counter = assets.wasm('counter');
const nestedGreeting = nested.embedded().file('greeting');
await rename(hidden, output);

assert.equal(await greeting.text(), 'Hello from an embedded asset\n');
assert.equal(await nestedGreeting.text(), 'Hello from an embedded asset\n');
assert.deepEqual(await assets.file('settings').json(), { greeting: 'hello', retries: 3 });
assert.deepEqual(
  new Uint8Array(await assets.file('blob').bytes()),
  Uint8Array.from({ length: 256 }, (_, index) => index),
);

const records = [];
const imports = { host: { record: (value) => records.push(value) } };
const first = await counter.instantiate({ imports });
const second = await counter.instantiate({ imports });
assert.equal(first.exports.increment(), 1);
assert.equal(first.exports.increment(), 2);
assert.equal(second.exports.read(), 0);
assert.deepEqual(records, [1, 2]);

await assert.rejects(
  counter.instantiate(),
  (error) =>
    error instanceof EmbeddedError &&
    error.reason === 'link' &&
    error.message.includes('host.record'),
);
await assert.rejects(
  assets.file('absent').text(),
  (error) =>
    error instanceof EmbeddedError &&
    error.reason === 'unknown-asset' &&
    error.assetId === 'absent',
);
