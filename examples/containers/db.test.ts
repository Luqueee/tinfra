import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

// Bind Vitest to the project; the callbacks get the bindings they destructure.
const test = t.test(vitest);

test('the database is a real Postgres', ({ db }) => {
  expect(db.url).toMatch(/^postgres:\/\//);
});

test('the service reads the same database', async ({ api, db }) => {
  expect(await (await fetch(api.url)).text()).toBe(db.url);
});
