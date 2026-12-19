import { connect } from 'node:net';
import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);

test('the cache is a real Redis on a random port', { needs: ['cache'] }, async ({ cache }) => {
  expect(cache['port']).not.toBe('6379');
  const reply = await new Promise<string>((resolve, reject) => {
    const socket = connect(Number(cache['port']), cache['host'], () => socket.write('PING\r\n'));
    socket.once('data', (data) => resolve(data.toString()));
    socket.once('error', reject);
  });
  expect(reply).toBe('+PONG\r\n');
});
