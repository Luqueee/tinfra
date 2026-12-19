import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

// Bind Vitest to the project; the callbacks get what `use` asks for.
const test = t.test(vitest);

test('returns a user that exists', { needs: ['api'] }, async ({ api }) => {
  expect(await api.client.call('getUser', { id: 'ada' })).toEqual({
    id: 'ada',
    name: 'Ada Lovelace',
  });
});

test('exposes a declared failure as data', { needs: ['api'] }, async ({ api }) => {
  const result = await api.client.result('getUser', { id: 'nobody' });
  expect(result.ok).toBe(false);
  expect(result.status).toBe(404);
});
