import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { buffer } from 'node:stream/consumers';
import { Cause, Deferred, Effect, Exit, FiberSet, Scope } from 'effect';
import { TinfraError } from '../../runtime/errors';
import { blameCaller } from '../../runtime/resources';
import type { Input, Provider, Resource } from '../../runtime/resources';
import type { Network, NetworkOptions, Script } from './model';
import { survive } from './survives';
import { endToEnd, forwardTo, forwardToFunction, Wire } from './wire';
import type { Forward, Handler } from './wire';

/** A service once its address is known. */
type Target = readonly [name: string, service: string | Handler];

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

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

function validate(targets: readonly Target[], { ports = {} }: NetworkOptions): void {
  for (const [name, service] of targets) {
    const problem = typeof service === 'string' ? addressProblem(service) : undefined;
    if (problem) throw invalid(`Service "${name}" ${problem}`);
  }
  const names = new Set(targets.map(([name]) => name));
  for (const name of Object.keys(ports)) {
    if (!names.has(name)) {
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

/** Listens on one address per service. */
const proxy = (targets: readonly Target[], options: NetworkOptions, wire: Wire) =>
  Effect.gen(function* () {
    const { ports = {}, host = '127.0.0.1' } = options;
    const fork = yield* FiberSet.makeRuntime();
    const addresses: (readonly [string, string])[] = [];
    for (const [name, service] of targets) {
      let address = '';
      const forward =
        typeof service === 'string'
          ? forwardTo(service)
          : forwardToFunction(service, () => address);
      const server = yield* Effect.acquireRelease(
        Effect.sync(() =>
          createServer((...exchange) => void fork(serve(name, forward, wire, exchange))),
        ),
        stop,
      );
      // Own keys only: a service may be called `constructor`.
      const port = (Object.hasOwn(ports, name) ? ports[name] : undefined) ?? 0;
      address = yield* listen(server, name, port, host);
      addresses.push([name, address]);
    }
    return addresses;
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
 * Listens and returns the live view. `close` is returned apart from it, so that releasing the
 * network does not depend on what whoever received the view did to it.
 */
async function start(targets: readonly Target[], options: NetworkOptions, signal: AbortSignal) {
  validate(targets, options);
  const wire = new Wire();
  const scope = Scope.makeUnsafe();
  const closed = Deferred.makeUnsafe<never, TinfraError>();
  const release = Scope.close(scope, Exit.void);
  const opening = Scope.provide(proxy(targets, options, wire), scope);
  const addresses = await execute(
    Effect.onError(opening, () => release),
    signal,
  );
  const names = targets.map(([name]) => name);

  let busy = false;
  const survives = (script: Script) => {
    const blame = blameCaller(survives);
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
  const url = Object.fromEntries(addresses);
  const view: Network = { url, survives, close, [Symbol.asyncDispose]: close };
  return { addresses, view, close };
}

/** Under a prefix: a service called `__proto__` would be lost among plain keys. */
const inputKey = (name: string) => `services.${name}`;

/**
 * Declares a network that can fail between your application and the services that it calls. Nothing
 * listens until the resource starts: with `open`, or as a resource of a project.
 *
 * @remarks Preview: its API may change in a minor version. Each start is a network of its own, and
 * in a project every test gets one unless the binding says otherwise. Its outputs are the local
 * addresses by service name, so `ref(net, 'bank')` gives one to another resource.
 * @example
 * await using net = await open(network({ services: { bank: 'http://localhost:4001' } }));
 * // Give net.url.bank to your application, then:
 * await net.survives({ example, run, check });
 */
export function network<const Name extends string = never>(
  options?: NetworkOptions<Name>,
): Resource<Record<Name, string>, NetworkOptions<Name>, Network<Name>>;
export function network(
  options: NetworkOptions = {},
): Resource<Record<string, string>, NetworkOptions, Network> {
  const { services: declared = {} } = options;
  const services = Object.entries(declared);
  const provider: Provider<NetworkOptions, Record<string, string>, Network> & {
    readonly local: true;
  } = {
    kind: 'network',
    ownership: 'owned',
    local: true,
    outputs: services.map(([name]) => name),
    async acquire(config, inputs, { signal }) {
      const targets = services.map(([name, service]): Target => {
        const address = typeof service === 'function' ? service : (inputs[inputKey(name)] ?? '');
        return [name, address];
      });
      const { addresses, view, close } = await start(targets, config, signal);
      // Not the object of `view.url`: changing the view must not change what references read.
      const outputs = Object.fromEntries(addresses);
      return { outputs, view, ready: async () => {}, release: close };
    },
  };
  // References and templates are resolved by whoever starts the resource, like any other input.
  const inputs: Record<string, Input> = Object.fromEntries(
    services.flatMap(([name, service]): [string, Input][] =>
      typeof service === 'function' ? [] : [[inputKey(name), service]],
    ),
  );
  return { kind: 'network', provider, config: options, inputs };
}
