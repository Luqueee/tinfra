import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { nodeTest } from 'tinfra/node-test';
import t from '#project';

// Bind node:test to the project; the callbacks get what `needs` asks for.
const test = t.test(nodeTest);

test(
  'the service sees the database of the project',
  { needs: ['api', 'db'] },
  async ({ api, db }) => {
    assert.equal(await (await fetch(api.url)).text(), db.url);
  },
);

test('each test gets a fresh directory', { needs: ['scratch'] }, ({ scratch }) => {
  assert.equal(existsSync(scratch.dir), true);
});
