import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test(
  'the same client works on Redis, Valkey and Dragonfly',
  {
    needs: ['redis', 'valkey', 'dragonfly'],
  },
  async (env) => {
    for (const { client } of [env.redis, env.valkey, env.dragonfly]) {
      await client.set('session:1', 'ana');
      await client.set('session:2', 'bea', { ttlSeconds: 60 });
      expect(await client.get('session:1')).toBe('ana');
      expect(await client.get('session:9')).toBeUndefined();
      expect(await client.count('session:*')).toBe(2);
      expect(await client.delete('session:1')).toBe(true);
      expect(await client.exists('session:1')).toBe(false);
    }
  },
);
