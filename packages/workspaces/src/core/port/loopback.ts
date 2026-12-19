import { createServer } from 'node:net';

/**
 * Finds a free loopback port by binding it and releasing it. Another process can claim it before
 * the microVM binds it; that collision fails creation and the port is never reassigned.
 */
export function freeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((cause) =>
        cause || port === 0
          ? reject(cause ?? new Error('No loopback port was allocated'))
          : resolve(port),
      );
    });
  });
}
