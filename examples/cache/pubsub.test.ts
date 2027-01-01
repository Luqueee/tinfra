import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('a subscriber receives what is published on its channel', async ({
  redis,
  valkey,
  dragonfly,
}) => {
  for (const { client } of [redis, valkey, dragonfly]) {
    // Subscribe first: a message published before that reaches nobody.
    await using events = await client.subscribe(['orders']);
    await client.publish('orders', 'created');
    expect(await events.receive({ timeoutMs: 5000 })).toEqual({
      channel: 'orders',
      message: 'created',
    });
  }
});
