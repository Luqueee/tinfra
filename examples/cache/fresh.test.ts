import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

// Both tests write the same key and find it alone, whatever the order they run in: each has its own server.
for (const name of ['first', 'second'])
  test(`${name} test has a server of its own`, { needs: ['redis'] }, async ({ redis }) => {
    expect(await redis.client.count()).toBe(0);
    await redis.client.set('counter', name);
    expect(await redis.client.count()).toBe(1);
  });
