import { Effect } from 'effect';
import type { Scope } from 'effect';
import { disposeOf } from './dispose';
import { attemptOwned, own } from './lifetime';
import type { Lifetime } from './lifetime';

type Outputs = Readonly<Record<string, string>>;

/** One binding whose clients are being made, from the outputs its scope sees. */
export interface ClientRequest<R> {
  readonly name: string;
  readonly resource: R;
  readonly outputs: Outputs;
  /** The primary client, without alias, and the named ones, in the order they are made. */
  readonly clients: readonly {
    readonly alias?: string;
    readonly create: (
      outputs: Outputs,
      resource: R,
      context: {
        readonly binding: string;
        readonly signal: AbortSignal;
        readonly outputRoot: string;
        readonly outputProject?: string;
      },
    ) => Promise<unknown>;
  }[];
  /** Where the generated code of the project is. */
  readonly state: { readonly outputRoot?: string; readonly outputProject?: string };
  /** What closes these clients. */
  readonly scope: Scope.Scope;
  /** A test that is cancelled stops waiting for a factory that ignores its signal. */
  readonly interruptible?: boolean;
}

/** A client from before its factory is called. */
interface Making {
  client?: Promise<unknown>;
}

/** Waits for the client, also one that nothing waited for any more, and disposes it. */
function disposeMade({ client }: Making) {
  // The failure of the factory is for who waits for the client; only disposing fails the release.
  return client?.then(disposeOf, () => undefined);
}

/**
 * The one way the clients of a binding are made: it answers what the test receives, the outputs with
 * `client` and `clients`. Each client is owned before it is made, so none leaks when a later
 * factory fails.
 */
export function ownClients<R>(lifetime: Lifetime, request: ClientRequest<R>) {
  const { name, resource, outputs, clients, state, scope, interruptible = false } = request;
  const generated = {
    outputRoot: state.outputRoot ?? '.tinfra',
    ...(state.outputProject === undefined ? {} : { outputProject: state.outputProject }),
  };
  return Effect.gen(function* () {
    const view: Record<string, unknown> = { ...outputs };
    const named: [string, unknown][] = [];
    for (const { alias, create } of clients) {
      const what =
        alias === undefined ? `The client of "${name}"` : `The client "${alias}" of "${name}"`;
      const making: Making = {};
      // Owned before it is made: what arrives after a cancelled wait is still disposed.
      yield* own(lifetime, Effect.succeed(making), disposeMade, { what, scope });
      const made = attemptOwned(lifetime, (signal) => {
        making.client = create(outputs, resource, { binding: name, signal, ...generated });
        return making.client;
      });
      const client = yield* interruptible ? made : Effect.uninterruptible(made);
      if (alias === undefined) view['client'] = client;
      else named.push([alias, client]);
    }
    if (named.length) view['clients'] = Object.freeze(Object.fromEntries(named));
    return view;
  });
}
