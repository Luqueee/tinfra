import { createServer } from 'node:http';
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';
import { inspect } from 'node:util';

export interface Seen {
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
}

export type Answer = (path: string, response: ServerResponse) => void;

/** A loopback server that records what it was asked. */
export async function serve(answer: Answer) {
  const seen: Seen[] = [];
  const server = createServer((request, response) => {
    const path = request.url ?? '';
    seen.push({ path, headers: request.headers });
    answer(path, response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('No port');
  const close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return { origin: `http://127.0.0.1:${address.port}`, seen, close };
}

export function send(response: ServerResponse, status: number, body: Uint8Array | string = '') {
  response.writeHead(status).end(body);
}

export function redirect(response: ServerResponse, location: string) {
  response.writeHead(302, { location }).end();
}

export async function read(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  return Buffer.from(await new Response(stream).arrayBuffer());
}

export const context = (signal = new AbortController().signal) => ({ cwd: '.', signal });

/** Everything an error can show, causes included. */
export async function shown(pending: Promise<unknown>): Promise<string> {
  try {
    await pending;
  } catch (error) {
    return inspect(error, { depth: 10 });
  }
  throw new Error('Expected a rejection');
}
