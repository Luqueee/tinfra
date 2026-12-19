import assert from 'node:assert/strict';
import t from './tinfra.config';

if (!process.env.TINFRA_NESTLET_INPUT)
  throw new Error('Set TINFRA_NESTLET_INPUT for the KVM smoke.');

async function greeting(url: string) {
  const response = await fetch(url, { redirect: 'error' });
  assert.equal(response.status, 200);
  assert.equal(await response.json(), 'hello from Tinfra');
}

await using first = await t.start(['api']);
await using second = await t.start(['api']);
assert.notEqual(new URL(first.api.url).port, new URL(second.api.url).port);
await greeting(first.api.url);
await greeting(second.api.url);
await first[Symbol.asyncDispose]();
await assert.rejects(fetch(first.api.url));
await greeting(second.api.url);
console.log('Parallel KVM sessions used distinct HTTP endpoints and released both.');
