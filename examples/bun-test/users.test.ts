import { existsSync } from 'node:fs';
import { expect } from 'bun:test';
import { bunTest } from 'tinfra/bun';
import lq from '#project';

// Bind `bun test` to the project; the callbacks get what `needs` asks for.
const test = lq.test(bunTest);

test(
  'the service sees the database of the project',
  { needs: ['api', 'db'] },
  async ({ api, db }) => {
    expect(await (await fetch(api.url)).text()).toBe(db.url);
  },
);

test('each test gets a fresh directory', { needs: ['scratch'], timeout: 10_000 }, ({ scratch }) => {
  expect(existsSync(scratch.dir)).toBe(true);
});
