import type { IncomingMessage } from 'node:http';
import { open } from '../../../../src/runtime/environment';
import { httpFaults, network } from '../../../../src/protocols/network';
import { upstream } from '../proxy/peers';

/** A real bank that keeps a ledger, behind a network of its own. */
export async function bank() {
  const charges: { key: string; body: string }[] = [];
  const { url: address } = await upstream((request: IncomingMessage, response) => {
    const parts: Buffer[] = [];
    request.on('data', (part: Buffer) => parts.push(part));
    request.on('end', () => {
      const key = String(request.headers['idempotency-key'] ?? '');
      const repeated = request.url === '/once' && charges.some((charge) => charge.key === key);
      if (request.method === 'POST' && !repeated) {
        charges.push({ key, body: Buffer.concat(parts).toString() });
      }
      response.writeHead(request.url === '/bad' ? 400 : 201, {
        'content-type': 'application/json',
      });
      response.end('{"ok":true}');
    });
  });
  const opened = await open(network({ services: { bank: address } }));
  const url: string = opened.url.bank;
  const post = (key: string, path = '/charges', body = '{}') =>
    fetch(url + path, {
      method: 'POST',
      headers: { 'idempotency-key': key, 'content-type': 'application/json' },
      body,
    }).then(
      async (response) => {
        await response.arrayBuffer();
        return response.status;
      },
      () => 'lost' as const,
    );
  return { net: opened, faults: httpFaults(opened), charges, post, url };
}
