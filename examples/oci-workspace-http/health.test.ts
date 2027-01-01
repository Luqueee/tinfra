import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('returns the configured greeting', async ({ api }) => {
  // The workload sends JSON without a content type, which a typed client refuses.
  const response = await fetch(`${api.url}/health`);
  expect(response.status).toBe(200);
  expect(await response.json()).toBe('hello from Tinfra');
});
