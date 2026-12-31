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

/**
 * The one way the clients of a binding are made: it answers what the test receives, the outputs with
 * `client` and `clients`. Each client is owned as soon as it exists, so none leaks when a later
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
      const client = yield* own(
        lifetime,
        attemptOwned(lifetime, (signal) => create(outputs, resource, { signal, ...generated })),
        disposeOf,
        { what, interruptible, scope },
      );
      if (alias === undefined) view['client'] = client;
      else named.push([alias, client]);
    }
    if (named.length) view['clients'] = Object.freeze(Object.fromEntries(named));
    return view;
  });
}
