import { createServer } from 'node:net';
import type { Socket } from 'node:net';
import { expect, it } from 'vitest';
import { keyValueClient } from '../../../../src/runtime/databases';
import type { KeyValueClient } from '../../../../src/runtime/databases';
import { redisDriver } from '../../../../src/infrastructure/drivers/redis';
import { gate } from '../../../runtime/databases/support';

const subscribed = (channel: string) =>
  `*3\r\n$9\r\nsubscribe\r\n$${channel.length}\r\n${channel}\r\n:1\r\n`;

/**
 * A server that stops answering a connection from the command `silentFrom` on, and never closes its
 * own end: the case no real server can be made to reproduce on demand.
 */
async function hungServer(silentFrom: string) {
  const sockets: Socket[] = [];
  const silent = gate();
  const released: Promise<unknown>[] = [];
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    sockets.push(socket);
    released.push(new Promise((resolve) => socket.once('end', resolve)));
    let answering = true;
    socket.on('data', (chunk) => {
      for (const [, name = '', argument = ''] of String(chunk).matchAll(
        /\*\d+\r\n\$\d+\r\n(\w+)\r\n(?:\$\d+\r\n([^\r]*)\r\n)?/g,
      )) {
        if (name.toLowerCase() === silentFrom) {
          answering = false;
          void silent.pass();
        }
        if (!answering) return;
        if (name.toLowerCase() === 'info') socket.write('$0\r\n\r\n');
        else socket.write(name.toLowerCase() === 'subscribe' ? subscribed(argument) : '+OK\r\n');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Missing peer address');
  return {
    url: `redis://127.0.0.1:${address.port}`,
    silent: silent.entered,
    /** Every connection the client opened has been closed on its side. */
    released: () => Promise.all(released),
    [Symbol.asyncDispose]: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

it.each([
  ['a GET', 'get', (client: KeyValueClient) => client.get('k')],
  ['the SELECT of database(n)', 'select', (client: KeyValueClient) => client.database(1)],
])('closes while the server never answers %s', async (_, command, call) => {
  await using server = await hungServer(command);
  const client = await keyValueClient(redisDriver, { url: server.url });
  const pending = call(client).then(
    () => 'answered',
    (error: unknown) => String(error),
  );
  await server.silent;
  await client[Symbol.asyncDispose]();
  expect(await pending).toContain('The key-value client is closed');
  await server.released();
});

it('closes a client and its subscription when the server stops answering afterwards', async () => {
  await using server = await hungServer('quit');
  const client = await keyValueClient(redisDriver, { url: server.url });
  const events = await client.subscribe(['orders']);
  await events[Symbol.asyncDispose]();
  await client[Symbol.asyncDispose]();
  await server.released();
});
