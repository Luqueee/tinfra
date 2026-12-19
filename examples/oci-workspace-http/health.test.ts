import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('returns the configured greeting', { needs: ['api'] }, async ({ api }) => {
  expect(await api.client.call('health')).toBe('hello from Tinfra');
});
