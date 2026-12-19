import { existsSync } from 'node:fs';
import { expect } from 'bun:test';
import { bunTest } from 'tinfra/bun-test';
import t from './tinfra.config';

// Bind Bun's test runner to the project; the callbacks get what `needs` asks for.
const test = t.test(bunTest);

test(
  'the service sees the database of the project',
  { needs: ['api', 'db'] },
  async ({ api, db }) => {
    expect(await (await fetch(api.url)).text()).toBe(db.url);
  },
);

test('each test gets a fresh directory', { needs: ['scratch'] }, ({ scratch }) => {
  expect(existsSync(scratch.dir)).toBe(true);
});
