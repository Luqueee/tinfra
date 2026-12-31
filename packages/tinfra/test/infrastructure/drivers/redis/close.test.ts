import { createServer } from 'node:net';
import type { Socket } from 'node:net';
import { expect, it } from 'vitest';
import { keyValueClient } from '../../../../src/runtime/databases';
import type { KeyValueClient } from '../../../../src/runtime/databases';
import { redisDriver } from '../../../../src/infrastructure/drivers/redis';
import { drain, gate } from '../../../runtime/databases/support';

const subscribed = (channel: string) =>
  `*3\r\n$9\r\nsubscribe\r\n$${channel.length}\r\n${channel}\r\n:1\r\n`;

function reply(command: string, argument: string, refused: string) {
  if (command === refused) return '-NOPERM\r\n';
  if (command === 'info') return '$0\r\n\r\n';
  return command === 'subscribe' ? subscribed(argument) : '+OK\r\n';
}

/**
 * A server that stops answering a connection from the command `silentFrom` on, and never closes its
 * own end: the case no real server can be made to reproduce on demand. The first `answered`
 * connections keep being answered and are closed; `late` is sent once the client closes a silent
 * one; `silent` resolves when `waiting` connections have gone silent.
 */
async function hungServer(
  silentFrom: string,
  { answered = 0, late = '', refused = '', waiting = 1 } = {},
) {
  const sockets: Socket[] = [];
  const silent = gate();
  const released: Promise<unknown>[] = [];
  let silenced = 0;
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    const spared = sockets.push(socket) <= answered;
    released.push(new Promise((resolve) => socket.once('end', resolve)));
    let answering = true;
    socket.once('end', () => {
      if (spared) socket.end();
      else if (late && !answering) socket.end(late);
    });
    socket.on('data', (chunk) => {
      for (const [, name = '', argument = ''] of String(chunk).matchAll(
        /\*\d+\r\n\$\d+\r\n(\w+)\r\n(?:\$\d+\r\n([^\r]*)\r\n)?/g,
      )) {
        const command = name.toLowerCase();
        if (command === silentFrom && !spared) {
          answering = false;
          if ((silenced += 1) === waiting) void silent.pass();
        }
        if (!answering) return;
        socket.write(reply(command, argument, refused));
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

const outcome = (pending: Promise<unknown>) =>
  pending.then(
    () => 'answered',
    (error: unknown) => String(error),
  );

it.each([
  ['its connection', 'info', 'orders'],
  ['SUBSCRIBE', 'subscribe', 'orders'],
  ['PSUBSCRIBE', 'psubscribe', 'orders.*'],
])(
  'releases the subscriber when the client closes before the store answers %s',
  async (_, command, channel) => {
    await using server = await hungServer(command, { answered: 1 });
    const client = await keyValueClient(redisDriver, { url: server.url });
    const pending = outcome(client.subscribe([channel]));
    await server.silent;
    await client[Symbol.asyncDispose]();
    expect(await pending).toContain('The key-value client is closed');
    await server.released();
  },
);

it('releases the subscriber when the owner cancels while the store has not confirmed', async () => {
  await using server = await hungServer('subscribe');
  const owner = new AbortController();
  await using client = await keyValueClient(redisDriver, { url: server.url }, owner);
  const pending = outcome(client.subscribe(['orders']));
  await server.silent;
  owner.abort(new Error('the test ended'));
  expect(await pending).toContain('the test ended');
  await server.released();
});

it('hands out nothing when the store confirms while the client closes', async () => {
  await using server = await hungServer('subscribe', { late: subscribed('orders') });
  const client = await keyValueClient(redisDriver, { url: server.url });
  const pending = outcome(client.subscribe(['orders']));
  await server.silent;
  await client[Symbol.asyncDispose]();
  expect(await pending).toContain('The key-value client is closed');
  await server.released();
});

it('closes a subscription and its client at once', async () => {
  await using server = await hungServer('quit');
  const client = await keyValueClient(redisDriver, { url: server.url });
  const events = await client.subscribe(['orders']);
  await Promise.all([events[Symbol.asyncDispose](), client[Symbol.asyncDispose]()]);
  await server.released();
});

it('releases every subscriber still waiting when the client closes', async () => {
  await using server = await hungServer('subscribe', { waiting: 2 });
  const client = await keyValueClient(redisDriver, { url: server.url });
  const orders = outcome(client.subscribe(['orders']));
  const invoices = outcome(client.subscribe(['invoices']));
  await server.silent;
  await client[Symbol.asyncDispose]();
  expect(await orders).toContain('The key-value client is closed');
  expect(await invoices).toContain('The key-value client is closed');
  await server.released();
});

it('reports a subscription the store refuses, once its subscriber is released', async () => {
  await using server = await hungServer('quit', { answered: 1, refused: 'subscribe' });
  const client = await keyValueClient(redisDriver, { url: server.url });
  const refusal = await outcome(client.subscribe(['orders']));
  expect(refusal).toContain('Redis client connection failed');
  await client.set('still', 'usable');
  await client[Symbol.asyncDispose]();
  await server.released();
});

it('releases a subscription confirmed as the client closes before reporting it closed', async () => {
  await using server = await hungServer('quit', { answered: 1 });
  let closing: PromiseLike<void> | undefined;
  let release: (() => Promise<void>) | undefined;
  const driver: typeof redisDriver = {
    async connect(outputs, options) {
      const connection = await redisDriver.connect(outputs, options);
      return {
        ...connection,
        async subscribe(...args) {
          const subscriber = await connection.subscribe(...args);
          release = subscriber.close;
          // Before the client has taken it over from the driver.
          closing = client[Symbol.asyncDispose]();
          return subscriber;
        },
      };
    },
  };
  const client = await keyValueClient(driver, { url: server.url });
  expect(await outcome(client.subscribe(['orders']))).toContain('The key-value client is closed');
  await closing;
  let released = false;
  void release?.().then(() => (released = true));
  await drain();
  expect(released).toBe(true);
});
