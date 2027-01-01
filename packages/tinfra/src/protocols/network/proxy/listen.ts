import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { buffer } from 'node:stream/consumers';
import type { Duplex } from 'node:stream';
import { Effect, FiberSet } from 'effect';
import type { TinfraError } from '../../../runtime/errors';
import type { NetworkOptions, NetworkService } from '../model';
import type { Wire } from '../wire';
import { faulted } from './faulted';
import { invalid } from './invalid';
import { played } from './played';
import { remote } from './remote';
import { endToEnd } from './service';
import type { Service } from './service';

/** A service once its address is known. */
export type Target = readonly [name: string, service: Extract<NetworkService, Function> | string];

type Exchange = readonly [IncomingMessage, ServerResponse];

/** A fault needs the whole call and the whole reply before it can say what happened. */
const collected = (name: string, service: Service, wire: Wire, [incoming, outgoing]: Exchange) =>
  Effect.gen(function* () {
    const { method = 'GET', url: path = '/' } = incoming;
    if (incoming.headers.expect !== undefined) outgoing.writeContinue();
    const body = yield* Effect.tryPromise(() => buffer(incoming));
    const message = { method, path, headers: endToEnd(incoming.headers), body };
    const reply = yield* wire.pass(name, message, service.forward(message));
    if (!reply) return incoming.socket.destroy();
    outgoing.writeHead(reply.status, reply.headers);
    outgoing.addTrailers(reply.trailers ?? {});
    return outgoing.end(reply.body);
  });

/** Answers one call. A service that cannot be reached looks the same as a broken one. */
const serve = (name: string, service: Service, wire: Wire, exchange: Exchange) =>
  Effect.suspend(() => {
    if (wire.armed) return collected(name, service, wire, exchange);
    const { fault } = wire;
    return fault ? faulted(name, service, fault, exchange) : service.stream(...exchange);
  }).pipe(Effect.catchCause(() => Effect.sync(() => exchange[0].socket.destroy())));

/** Answers on a socket that the HTTP server no longer handles, and closes it. */
function reject(socket: Duplex, status: string, text = ''): void {
  socket.on('error', () => socket.destroy());
  const head = [`HTTP/1.1 ${status}`, 'Connection: close', 'Content-Type: text/plain'];
  head.push(`Content-Length: ${Buffer.byteLength(text)}`);
  socket.end(`${head.join('\r\n')}\r\n\r\n${text}`, () => socket.destroy());
}

/** Upgrades, tunnels and HTTP/2 cannot be broken call by call, so they are not carried at all. */
function refuseProtocols(server: Server, name: string, wire: Wire): void {
  const refuse = (protocol: string, socket: Duplex) => {
    wire.refuse(`${name} ${protocol}`);
    const text = `Service "${name}": the network does not carry ${protocol}`;
    reject(socket, '501 Not Implemented', text);
  };
  // A fixed name: what the caller wrote in the header must not reach reports or errors.
  server.on('upgrade', ({ headers }: IncomingMessage, socket: Duplex) =>
    refuse(
      /^(websocket|h2c)$/i.exec(headers.upgrade ?? '')?.[0].toLowerCase() ?? 'upgrade',
      socket,
    ),
  );
  server.on('connect', (_: IncomingMessage, socket: Duplex) => refuse('connect', socket));
  server.on('clientError', (error: NodeJS.ErrnoException, socket: Duplex) => {
    if (error.code === 'HPE_PAUSED_H2_UPGRADE') {
      wire.refuse(`${name} http2`);
      socket.destroy();
    } else if (!socket.writable) socket.destroy();
    else if (error.code === 'HPE_HEADER_OVERFLOW') {
      reject(socket, '431 Request Header Fields Too Large');
    } else reject(socket, '400 Bad Request');
  });
}

const listen = (server: Server, name: string, port: number, host: string) =>
  Effect.callback<string, TinfraError>((resume) => {
    server.once('error', (error) => {
      const message = `Service "${name}" cannot listen on ${host}:${port}: ${error.message}`;
      resume(Effect.fail(invalid(message, error)));
    });
    server.listen(port, host, () => {
      const bound = server.address();
      const reach = host === '0.0.0.0' ? '127.0.0.1' : host.includes(':') ? `[${host}]` : host;
      const used = typeof bound === 'object' && bound ? bound.port : port;
      resume(Effect.succeed(`http://${reach}:${used}`));
    });
  });

const stop = (server: Server) =>
  Effect.callback<void>((resume) => {
    server.close(() => resume(Effect.void));
    server.closeAllConnections();
  });

/** Listens on one address per service. */
export const proxy = (targets: readonly Target[], options: NetworkOptions, wire: Wire) =>
  Effect.gen(function* () {
    const { ports = {}, host = '127.0.0.1' } = options;
    const fork = yield* FiberSet.makeRuntime();
    const addresses: (readonly [string, string])[] = [];
    for (const [name, target] of targets) {
      let address = '';
      const service = typeof target === 'string' ? remote(target) : played(target, () => address);
      const answer = (...exchange: Exchange) => void fork(serve(name, service, wire, exchange));
      const server = yield* Effect.acquireRelease(
        Effect.sync(() =>
          // A proxy sets no deadline: a long upload is the business of the two ends.
          createServer({ requestTimeout: 0 }, answer).on('checkContinue', answer),
        ),
        stop,
      );
      refuseProtocols(server, name, wire);
      // Own keys only: a service may be called `constructor`.
      const port = (Object.hasOwn(ports, name) ? ports[name] : undefined) ?? 0;
      address = yield* listen(server, name, port, host);
      addresses.push([name, address]);
    }
    return addresses;
  });
