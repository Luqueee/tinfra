import { existsSync } from 'node:fs';
import { expect } from 'bun:test';
import { bunTest } from 'tinfra/bun-test';
import t from './tinfra.config';

const test = t.test(bunTest);

test('the service sees the database of the project', async ({ api, db }) => {
  expect(await (await fetch(api.url)).text()).toBe(db.url);
});

test('each test gets a fresh directory', ({ scratch }) => {
  expect(existsSync(scratch.dir)).toBe(true);
});
