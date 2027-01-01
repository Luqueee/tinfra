import { request } from 'node:http';
import type { ClientRequest, IncomingMessage, RequestOptions, Server } from 'node:http';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import type { RequestListener } from 'node:http';
import { readFileSync } from 'node:fs';
import { afterEach } from 'vitest';
import { open } from '../../../../src/runtime/environment';
import { network } from '../../../../src/protocols/network';
import type { NetworkService } from '../../../../src/protocols/network';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).toReversed()) await close();
});

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function until(met: () => boolean | Promise<boolean>): Promise<void> {
  for (let tries = 0; tries < 300; tries += 1) {
    if (await met()) return;
    await sleep(10);
  }
  throw new Error('It never happened');
}

const certificate = (file: string) =>
  readFileSync(new URL(`../../clients/rpc/fixtures/${file}.pem`, import.meta.url));

/** A real service listening on loopback. */
export async function upstream(listener: RequestListener, secure = false) {
  const server: Server = secure
    ? createSecureServer(
        { cert: certificate('localhost-cert'), key: certificate('localhost-key') },
        listener,
      )
    : createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanup.push(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const address = server.address();
  if (typeof address !== 'object' || !address) throw new Error('No port');
  const { port } = address;
  const connections = () =>
    new Promise<number>((resolve) => server.getConnections((_, count) => resolve(count)));
  return { server, connections, url: `http${secure ? 's' : ''}://127.0.0.1:${port}` };
}

/** A network in front of one service called `bank`. */
export async function through(bank: NetworkService) {
  const net = await open(network({ services: { bank } }));
  cleanup.push(() => net.close());
  return { net, url: net.url.bank };
}

/** A request whose body and reply the test moves by hand. */
export function call(url: string, options: RequestOptions = {}) {
  const sent: ClientRequest = request(url, { agent: false, ...options });
  const replied = new Promise<IncomingMessage>((resolve, reject) => {
    sent.once('response', resolve);
    sent.on('error', reject);
  });
  replied.catch(() => {});
  cleanup.push(() => sent.destroy());
  return { sent, replied };
}
