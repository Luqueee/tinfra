import { keyValueClient, redisDriver } from 'tinfra';
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('a session can be revoked', async ({ cache }) => {
  expect(cache.port).not.toBe('6379');
  const url = `redis://${cache.host}:${cache.port}`;
  await using sessions = await keyValueClient(redisDriver, { url });

  await sessions.set('session:abc', 'user:42');
  expect(await sessions.get('session:abc')).toBe('user:42');

  await sessions.delete('session:abc');
  expect(await sessions.get('session:abc')).toBeUndefined();
});
