import assert from 'node:assert/strict';
import t from './tinfra.config';

if (!process.env.TINFRA_NESTLET_INPUT)
  throw new Error('Set TINFRA_NESTLET_INPUT for the KVM smoke.');

async function greeting(url: string) {
  const response = await fetch(url, { redirect: 'error' });
  assert.equal(response.status, 200);
  assert.equal(await response.json(), 'hello from Tinfra');
}

await using first = await t.start({ needs: ['api'] });
await using second = await t.start({ needs: ['api'] });
assert.notEqual(new URL(first.values.api.url).port, new URL(second.values.api.url).port);
await greeting(first.values.api.url);
await greeting(second.values.api.url);
await first.close();
await assert.rejects(fetch(first.values.api.url));
await greeting(second.values.api.url);
console.log('Parallel KVM sessions used distinct HTTP endpoints and released both.');
