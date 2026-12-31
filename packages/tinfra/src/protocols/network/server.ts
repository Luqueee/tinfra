import { createServer, request as requestHttp } from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage, Server, ServerResponse } from 'node:http';
import { request as requestHttps } from 'node:https';
import { buffer } from 'node:stream/consumers';
import { Cause, Deferred, Effect, Exit, FiberSet, Scope } from 'effect';
import { TinfraError } from '../../runtime/errors';
import { blameCaller } from '../../runtime/resources';
import type { Network, NetworkOptions, NetworkService, Script } from './model';
import { survive } from './survives';
import { Wire } from './wire';
import type { Message, Reply } from './wire';

type Forward = (message: Message) => Effect.Effect<Reply, unknown>;

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

/** Headers that belong to one connection, not to the message. */
const HOP_BY_HOP = [
  'host',
  'expect',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

function endToEnd(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const listed = (headers.connection ?? '').split(',').map((name) => name.trim().toLowerCase());
  const drop = new Set([...HOP_BY_HOP, ...listed]);
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !drop.has(name)));
}

/** Sends the bytes as they came, to a new connection: a reused one may already be closing. */
const forwardTo = (address: string): Forward => {
  const { protocol, hostname, port, pathname } = new URL(address);
  const send = protocol === 'https:' ? requestHttps : requestHttp;
  const target = {
    protocol,
    hostname: hostname.replace(/^\[|\]$/g, ''),
    port,
    agent: false as const,
  };
  return ({ method, path, headers, body }) =>
    Effect.callback<Reply, unknown>((resume) => {
      const failed = (error: unknown) => resume(Effect.fail(error));
      const length = body.length > 0 && { 'content-length': body.length };
      const outgoing = send(
        {
          ...target,
          method,
          path: pathname.replace(/\/$/, '') + path,
          headers: { ...headers, ...length },
        },
        (response) => {
          buffer(response).then((content) => {
            const reply = {
              status: response.statusCode ?? 502,
              headers: endToEnd(response.headers),
            };
            resume(Effect.succeed({ ...reply, body: content }));
          }, failed);
        },
      );
      outgoing.once('error', failed);
      outgoing.end(body);
      return Effect.sync(() => outgoing.destroy());
    });
};

const forwardToFunction =
  (service: Exclude<NetworkService, string>, address: () => string): Forward =>
  ({ method, path, headers, body }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const request = new Request(address() + path, {
          method,
          headers: Object.entries(headers).flatMap(([name, value]) =>
            [value ?? []].flat().map((one): [string, string] => [name, one]),
          ),
          body: body.length > 0 ? new Uint8Array(body) : null,
          signal,
        });
        const response = await service(request);
        const cookies = response.headers.getSetCookie();
        return {
          status: response.status,
          headers: endToEnd({
            ...Object.fromEntries(response.headers),
            ...(cookies.length > 0 && { 'set-cookie': cookies }),
          }),
          body: new Uint8Array(await response.arrayBuffer()),
        };
      },
      catch: (error) => error,
    });

/** Answers one call. A service that cannot be reached looks the same as a broken one. */
const serve = (
  name: string,
  forward: Forward,
  wire: Wire,
  [incoming, outgoing]: readonly [IncomingMessage, ServerResponse],
) =>
  Effect.gen(function* () {
    const { method = 'GET', url: path = '/' } = incoming;
    const body = yield* Effect.tryPromise(() => buffer(incoming));
    const message = { method, path, headers: endToEnd(incoming.headers), body };
    const reply = yield* wire.pass(name, message, forward(message));
    if (reply) outgoing.writeHead(reply.status, reply.headers).end(reply.body);
    else incoming.socket.destroy();
  }).pipe(Effect.catch(() => Effect.sync(() => incoming.socket.destroy())));

const invalid = (message: string, cause?: unknown) =>
  new TinfraError('invalid_network', message, cause === undefined ? undefined : { cause });

/** Never repeats the address: it may carry a password. */
function addressProblem(address: string): string | undefined {
  if (!URL.canParse(address)) return 'is not a URL';
  const { protocol, hostname, username, password } = new URL(address);
  if (protocol !== 'http:' && protocol !== 'https:') return 'is not an http: or https: address';
  if (username !== '' || password !== '') return 'has a user or a password in its address';
  if (LOOPBACK.includes(hostname)) return undefined;
  return 'is not on this machine. To call it anyway, give a function: (request) => fetch(...)';
}

function validate({ services = {}, ports = {} }: NetworkOptions): void {
  for (const [name, service] of Object.entries(services)) {
    const problem = typeof service === 'string' ? addressProblem(service) : undefined;
    if (problem) throw invalid(`Service "${name}" ${problem}`);
  }
  for (const name of Object.keys(ports)) {
    if (!Object.hasOwn(services, name)) {
      throw invalid(`"ports" names "${name}", which is not in "services"`);
    }
  }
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

const open = ({ services = {}, ports = {}, host = '127.0.0.1' }: NetworkOptions, wire: Wire) =>
  Effect.gen(function* () {
    const fork = yield* FiberSet.makeRuntime();
    const url: Record<string, string> = {};
    for (const [name, service] of Object.entries(services)) {
      const forward =
        typeof service === 'string'
          ? forwardTo(service)
          : forwardToFunction(service, () => `${url[name]}`);
      const server = yield* Effect.acquireRelease(
        Effect.sync(() =>
          createServer((...exchange) => void fork(serve(name, forward, wire, exchange))),
        ),
        stop,
      );
      url[name] = yield* listen(server, name, ports[name] ?? 0, host);
    }
    return url;
  });

/** The Promise boundary: keeps cancellation and the original error. */
async function execute<A>(effect: Effect.Effect<A, unknown>, signal?: AbortSignal): Promise<A> {
  signal?.throwIfAborted();
  const exit = await Effect.runPromiseExit(effect, signal ? { signal } : undefined);
  if (Exit.isSuccess(exit)) return exit.value;
  if (signal?.aborted) throw signal.reason;
  throw Cause.squash(exit.cause);
}

/**
 * Puts a network that can fail between your application and the services that it calls.
 *
 * @remarks Preview: its API may change in a minor version.
 * @example
 * await using net = await network({ services: { bank: 'http://localhost:4001' } });
 * // Give net.url.bank to your application, then:
 * await net.survives({ example, run, check });
 */
export function network<const Name extends string = never>(
  options?: NetworkOptions<Name>,
): Promise<Network<Name>>;
export async function network(options: NetworkOptions = {}): Promise<Network> {
  validate(options);
  const wire = new Wire();
  const scope = Scope.makeUnsafe();
  const closed = Deferred.makeUnsafe<never, TinfraError>();
  const release = Scope.close(scope, Exit.void);
  const opening = Scope.provide(open(options, wire), scope);
  const url = await execute(Effect.onError(opening, () => release));

  let busy = false;
  const survives = (script: Script) => {
    const blame = blameCaller(survives);
    const names = Object.keys(url);
    const free = Effect.sync(() => {
      busy = false;
    });
    const program = Effect.suspend(() => {
      if (busy) {
        const message = 'This network is already running a scenario: wait for it, or open another';
        return Effect.fail(new TinfraError('network_busy', message));
      }
      busy = true;
      return survive(wire, script, names).pipe(
        Effect.raceFirst(Deferred.await(closed)),
        Effect.ensuring(Effect.andThen(wire.end, free)),
      );
    });
    return execute(Effect.mapError(program, blame), script.signal);
  };

  let closing: Promise<void> | undefined;
  const stopped = new TinfraError('scenario_failed', 'The network was closed');
  const close = () =>
    (closing ??= execute(Effect.andThen(Deferred.fail(closed, stopped), release)));
  return { url, survives, close, [Symbol.asyncDispose]: close };
}
