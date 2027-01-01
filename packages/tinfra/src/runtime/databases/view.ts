import { DatabaseError } from './relational/errors';
import type { Session } from './relational/open';

const viewed = Symbol('view');

/** The shared connection as one consumer sees it: disposing it leaves the connection open. */
function viewSession<C>(shared: Session<C>, until: AbortSignal): Session<C> {
  const closed = new AbortController();
  const ends = AbortSignal.any([until, closed.signal]);
  return {
    run: (program) => shared.run(program, ends),
    async [Symbol.asyncDispose]() {
      closed.abort(new DatabaseError({ message: 'The database client is closed' }));
    },
  };
}

/**
 * Builds a data client over `opened`, and remembers how to build its views: the same client over
 * the same connection, whose calls also end with a signal.
 *
 * @param over - Builds the client; `until` is the signal of a view, absent for the client itself.
 */
export function viewable<C, T extends object>(
  opened: Session<C>,
  over: (connection: Session<C>, until?: AbortSignal) => T,
): T {
  return Object.defineProperty(over(opened), viewed, {
    value: (until: AbortSignal) => over(viewSession(opened, until), until),
  });
}

/** The `scoped` of a data client factory: one view of the shared client for each consumer. */
export function dataView(client: unknown, { signal }: { readonly signal: AbortSignal }): unknown {
  const view: unknown = Reflect.get(Object(client), viewed);
  return typeof view === 'function' ? view(signal) : client;
}
