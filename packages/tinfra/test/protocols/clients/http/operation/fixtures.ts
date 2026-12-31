import type { StandardSchemaV1 } from '@standard-schema/spec';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

export function schema<Input, Output = Input>(
  parse: (value: unknown) => Output | undefined,
): StandardSchemaV1<Input, Output> {
  return {
    '~standard': {
      version: 1,
      vendor: 'tinfra-test',
      validate(value) {
        const parsed = parse(value);
        return parsed === undefined
          ? { issues: [{ message: 'Invalid value' }] }
          : { value: parsed };
      },
    },
  };
}

export function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined;
}

export interface Peer {
  readonly url: string;
  readonly requests: {
    readonly url: string;
    readonly headers: IncomingMessage['headers'];
    readonly body: string;
  }[];
  readonly close: () => Promise<void>;
}

export type Route = (request: IncomingMessage, response: ServerResponse, body: string) => void;

export function reply(
  response: ServerResponse,
  status: number,
  body = '',
  type = 'application/json',
): void {
  response.writeHead(status, body === '' ? {} : { 'content-type': type });
  response.end(body);
}

export async function peer(route: Route): Promise<Peer> {
  const requests: Peer['requests'] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      requests.push({ url: request.url ?? '', headers: request.headers, body });
      route(request, response, body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Missing peer address');
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
