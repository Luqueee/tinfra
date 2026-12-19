import { existsSync } from 'node:fs';
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

// Bind Vitest to the project; the callbacks get what `needs` asks for.
const test = t.test(vitest);

test(
  'the service sees the database of the project',
  { needs: ['api', 'db'] },
  async ({ api, db }) => {
    expect(await (await fetch(api.url)).text()).toBe(db.url);
  },
);

test('each test gets a fresh directory', { needs: ['scratch'] }, ({ scratch }) => {
  expect(existsSync(scratch)).toBe(true);
});
