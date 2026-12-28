import assert from 'node:assert/strict';
import { nodeTest } from 'tinfra/node-test';
import t from './tinfra.config.ts';

const test = t.test(nodeTest);
test('greets over HTTP', async ({ service }) => {
  const response = await fetch(service.url);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'Hello, Tinfra!');
});
