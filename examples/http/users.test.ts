import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

// Bind Vitest to the project; the callbacks get the bindings they destructure.
const test = t.test(vitest);

test('returns a user that exists', async ({ api }) => {
  expect(await api.client.getUser.call({ path: { id: 'ada' } })).toEqual({
    id: 'ada',
    name: 'Ada Lovelace',
  });
});

test('exposes a declared failure as data', async ({ api }) => {
  const result = await api.client.getUser.result({ path: { id: 'nobody' } });
  // Narrows the result to the 404 branch, or throws naming both statuses.
  expect(result.expectStatus(404).data.message).toBe('User not found');
});
