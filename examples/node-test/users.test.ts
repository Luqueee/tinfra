import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { nodeTest } from 'tinfra/node-test';
import t from '#project';

const test = t.test(nodeTest);

test('the service sees the database of the project', async ({ api, db }) => {
  assert.equal(await (await fetch(api.url)).text(), db.url);
});

test('each test gets a fresh directory', ({ scratch }) => {
  assert.equal(existsSync(scratch.dir), true);
});
