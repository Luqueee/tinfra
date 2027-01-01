import { Cause, Deferred, Effect, Exit, Scope } from 'effect';
import { TinfraError } from '../../runtime/errors';
import { blameCaller } from '../../runtime/resources';
import type { Input, Provider, Resource } from '../../runtime/resources';
import { Activation } from './faults/activation';
import { HOST } from './faults/host';
import type { FaultHost } from './faults/host';
import type { Network, NetworkOptions, Script } from './model';
import { invalid } from './proxy/invalid';
import { proxy } from './proxy/listen';
import type { Target } from './proxy/listen';
import { survive } from './survives';
import { Wire } from './wire';

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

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

/** The Promise boundary: keeps cancellation and the original error. */
async function execute<A>(effect: Effect.Effect<A, unknown>, signal?: AbortSignal): Promise<A> {
  signal?.throwIfAborted();
  const exit = await Effect.runPromiseExit(effect, signal ? { signal } : undefined);
  if (Exit.isSuccess(exit)) return exit.value;
  if (signal?.aborted) throw signal.reason;
  throw Cause.squash(exit.cause);
}

const taken = () => {
  const message = 'This network is already running a scenario: wait for it, or open another';
  return new TinfraError('network_busy', message);
};

const wasClosed = () => new TinfraError('scenario_failed', 'The network was closed');

/** What the faults of this network use. */
function hosted(
  wire: Wire,
  url: Readonly<Record<string, string>>,
  closed: () => boolean,
): FaultHost {
  return {
    services: Object.keys(url),
    arm: (rule, arming, found = () => []) => {
      if (closed()) throw wasClosed();
      const free = wire.claim();
      if (!free) throw taken();
      const done = () => {
        wire.fault = undefined;
        free();
      };
      const setting = { reused: wire.activations > 1, endpoints: url, found, done };
      return (wire.fault = new Activation(rule, arming, setting));
    },
  };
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

  const survives = (script: Script) => {
    const blame = blameCaller(survives);
    const program = Effect.suspend(() => {
      const free = wire.claim();
      if (!free) return Effect.fail(taken());
      return survive(wire, script, names).pipe(
        Effect.raceFirst(Deferred.await(closed)),
        Effect.ensuring(Effect.andThen(wire.end, Effect.sync(free))),
      );
    });
    return execute(Effect.mapError(program, blame), script.signal);
  };

  let closing: Promise<void> | undefined;
  const close = () => {
    wire.fault?.interrupt();
    return (closing ??= execute(Effect.andThen(Deferred.fail(closed, wasClosed()), release)));
  };
  const url = Object.fromEntries(addresses);
  const view: Network = { url, survives, close, [Symbol.asyncDispose]: close };
  const host = hosted(wire, { ...url }, () => closing !== undefined);
  Object.defineProperty(view, HOST, { value: host });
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
