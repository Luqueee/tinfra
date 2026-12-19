import { createServer } from 'node:net';
import { expect, test } from 'vitest';
import { freeLoopbackPort } from '../../../src/core/port';

test('returns a loopback port that can be bound', async () => {
  const port = await freeLoopbackPort();
  const server = createServer();

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  await new Promise((resolve) => server.close(resolve));

  expect(port).toBeGreaterThan(0);
});
