import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { gzipSync } from 'node:zlib';
import { z } from 'zod';
import { playwright, puppeteer, web } from '../../../../../src/protocols/clients/web';
import type { ObservedPage } from '../../../../../src/protocols/clients/web';

export const html = { 'content-type': 'text/html' };

export type Handler = (request: IncomingMessage, response: ServerResponse) => void;

/** A real origin server that records every request it receives, as `METHOD path`. */
export async function startOrigin(routes: Readonly<Record<string, Handler>>) {
  const ledger: string[] = [];
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://origin').pathname;
    if (path === '/favicon.ico') response.writeHead(404).end();
    else if (path === '/') send(response, 200, '<!doctype html><title>t</title>', html);
    else {
      ledger.push(`${request.method} ${path}`);
      const route = routes[path];
      request.resume();
      request.on('end', () => (route ? route(request, response) : response.writeHead(404).end()));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('origin has no TCP address');
  const close = async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  const url = `http://127.0.0.1:${address.port}`;
  return { url, port: address.port, ledger, close, [Symbol.asyncDispose]: close };
}

/** Waits for every close, then reports those that failed. */
export async function closeAll(...closing: readonly (PromiseLike<unknown> | undefined)[]) {
  const settled = await Promise.allSettled(closing.map((one) => Promise.resolve(one)));
  const failed = settled.flatMap((one): unknown[] =>
    one.status === 'rejected' ? [one.reason] : [],
  );
  if (failed.length) throw new AggregateError(failed, 'test cleanup failed');
}

export function send(
  response: ServerResponse,
  status: number,
  body: string | Buffer,
  headers: Readonly<Record<string, string>> = {},
): void {
  response.writeHead(status, { 'content-type': 'application/json', ...headers });
  response.end(body);
}

export const json =
  (status: number, value: unknown, delayMs = 0): Handler =>
  (_request, response) => {
    setTimeout(() => send(response, status, JSON.stringify(value)), delayMs);
  };

export const gzipped =
  (body: string): Handler =>
  (_request, response) =>
    send(response, 200, gzipSync(body), { 'content-encoding': 'gzip' });

export const order = {
  method: 'POST',
  path: '/orders',
  responses: { 201: z.object({ orderId: z.number() }), 409: z.object({ reason: z.string() }) },
} as const;
export const cart = { method: 'DELETE', path: '/cart', responses: { 204: undefined } } as const;
export const payment = {
  method: 'POST',
  path: '/payments/authorize',
  responses: { 200: z.object({ accepted: z.boolean() }) },
} as const;

/** Runs a script in the page, in either driver, as an action. */
export const script = (page: ObservedPage, code: string) => async (): Promise<void> => {
  const native = page.native;
  if (!evaluates(native)) throw new Error('the native page cannot evaluate');
  await native.evaluate(code);
};

function evaluates(value: unknown): value is { evaluate(code: string): Promise<unknown> } {
  return typeof value === 'object' && value !== null && 'evaluate' in value;
}

export const post = (path: string, body: string) =>
  `void fetch(${JSON.stringify(path)}, { method: 'POST', body: ${JSON.stringify(body)} })`;

export const drivers = [
  ['Playwright', playwright],
  ['Puppeteer', puppeteer],
] as const;

/** A launched browser whose pages start at the origin's root. */
export async function opened(
  driver: Parameters<typeof web.launch>[0],
  baseUrl: string,
  settings?: Parameters<typeof web.launch>[1],
) {
  const browser = await web.launch(driver, settings);
  const page = async () => {
    const made = await browser.page({ baseUrl });
    await made.goto('/');
    return made;
  };
  const close = () => browser[Symbol.asyncDispose]();
  return { page, close, [Symbol.asyncDispose]: close };
}
