import { Effect } from 'effect';
import type { Scope } from 'effect';
import type { SessionError } from './effect';
import { attemptOwned, own } from './lifetime';
import type { Lifetime } from './lifetime';

/** One binding whose clients a consumer is about to use. */
export interface ViewRequest {
  readonly name: string;
  readonly clients: readonly {
    readonly alias?: string;
    readonly scoped?: (client: unknown, context: { readonly signal: AbortSignal }) => unknown;
  }[];
  /** The outputs with `client` and `clients`, as made once for whoever shares them. */
  readonly record: unknown;
  /** What releases the views; it has to close before the scope of the clients. */
  readonly scope: Scope.Scope;
  /** A test that is cancelled stops waiting for a `scoped` that ignores its signal. */
  readonly interruptible?: boolean;
}

type Viewed = Required<Pick<ViewRequest['clients'][number], 'scoped'>> & {
  readonly alias?: string;
};

interface Viewing {
  readonly ending: AbortController;
  view?: Promise<unknown>;
}

async function disposeView(view: unknown, client: unknown) {
  if (view === client || view === null || !['object', 'function'].includes(typeof view)) return;
  const dispose: unknown = Reflect.get(Object(view), Symbol.asyncDispose);
  if (typeof dispose === 'function') await Reflect.apply(dispose, view, []);
}

/** Ends what is pending through the view, then disposes it. */
function endView({ ending, view }: Viewing, client: unknown) {
  ending.abort();
  // The failure of `scoped` is for who waits for the view; only disposing fails the release.
  return view?.then(
    (made) => disposeView(made, client),
    () => undefined,
  );
}

function viewed(
  lifetime: Lifetime,
  request: ViewRequest,
  client: unknown,
  { alias, scoped }: Viewed,
) {
  const { name, scope, interruptible = false } = request;
  const what = alias === undefined ? `The view of "${name}"` : `The view "${alias}" of "${name}"`;
  return Effect.gen(function* () {
    const viewing: Viewing = { ending: new AbortController() };
    // Owned before it is made: what arrives after a cancelled wait is still disposed.
    const release = () => endView(viewing, client);
    yield* own(lifetime, Effect.succeed(viewing), release, { what, scope });
    const { signal } = viewing.ending;
    const { ends } = lifetime;
    const context = { signal: ends ? AbortSignal.any([ends, signal]) : signal };
    const made = attemptOwned(lifetime, () => {
      viewing.view = Promise.resolve().then(() => scoped(client, context));
      return viewing.view;
    });
    return yield* interruptible ? made : Effect.uninterruptible(made);
  });
}

const copy = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? { ...value } : {};

/** What one consumer receives of `record`: its own view of each client that has `scoped`. */
export function ownViews(
  lifetime: Lifetime,
  request: ViewRequest,
): Effect.Effect<Record<string, unknown>, SessionError> {
  return Effect.gen(function* () {
    const record = copy(request.record);
    const named = copy(record['clients']);
    for (const { alias, scoped } of request.clients) {
      const shared = alias === undefined ? record['client'] : named[alias];
      // A copy per test has no client yet where it is only asked for.
      if (!scoped || shared === undefined) continue;
      const client = alias === undefined ? { scoped } : { alias, scoped };
      const view = yield* viewed(lifetime, request, shared, client);
      if (alias === undefined) record['client'] = view;
      else named[alias] = view;
    }
    if (record['clients'] !== undefined) record['clients'] = Object.freeze(named);
    return record;
  });
}
