import { Effect, Exit, Scope } from 'effect';
import type { KeyValueClient } from './model';
import type { KeyValueConnection, KeyValueDriver } from './driver';
import { keyCommands } from './commands';
import type { Opened } from './commands';
import { pubsubCommands } from './pubsub/commands';
import { DatabaseError } from '../relational/errors';
import { attempt, refuse, session, settle } from '../relational/open';

const checkDatabase = (database: unknown) =>
  typeof database === 'number' && Number.isInteger(database) && database >= 0
    ? Effect.void
    : refuse('A database must be a whole number of at least 0');
const unnumbered = () => refuse('This store has no numbered databases');

type Outputs = Readonly<Record<string, string>>;

/** A derived client and how many `database(n)` handles still hold it. */
interface Shared {
  readonly client: Promise<AsyncDisposable>;
  readonly scope: Scope.Closeable;
  holders: number;
}

/** One caller's handle on a shared derived client: disposing it closes the connection only if no one else holds it. */
function holder(client: AsyncDisposable, shared: Shared): AsyncDisposable {
  let released = false;
  return {
    ...client,
    async [Symbol.asyncDispose]() {
      if (released) return;
      released = true;
      shared.holders -= 1;
      if (shared.holders === 0) await Effect.runPromise(Scope.close(shared.scope, Exit.void));
    },
  };
}

/**
 * The `database(n)` clients of one client: one connection per number while anyone holds it, closed
 * by its last handle or with the client that made it.
 */
function derivedDatabases(
  opened: Opened,
  open: (database: number) => Promise<AsyncDisposable>,
  scope: Scope.Closeable,
) {
  const derived = new Map<number, Shared>();
  const share = (database: number) => {
    const shared: Shared = { client: open(database), scope: Scope.forkUnsafe(scope), holders: 0 };
    derived.set(database, shared);
    const forget = () => {
      if (derived.get(database) === shared) derived.delete(database);
    };
    shared.client.catch(forget);
    const close = Effect.promise(() =>
      shared.client.then(
        (client) => client[Symbol.asyncDispose](),
        () => undefined,
      ),
    );
    // Forked: a scope that is already closed runs the finalizer at once.
    Effect.runFork(
      Scope.addFinalizer(shared.scope, Effect.sync(forget).pipe(Effect.andThen(close))),
    );
    return shared;
  };
  return async (database: number) => {
    await settle(checkDatabase(database));
    await opened.run((connection) => (connection.select ? Effect.void : unnumbered()));
    const shared = derived.get(database) ?? share(database);
    shared.holders += 1;
    return holder(await shared.client, shared);
  };
}

const select = (opened: Opened, database: number) =>
  opened.run((connection) =>
    connection.select
      ? attempt(() => connection.select?.(database) ?? Promise.resolve())
      : unnumbered(),
  );

/** The signals a client takes from its owner, or from the client it was derived from. */
interface Owner {
  readonly signal?: AbortSignal | undefined;
  readonly closing?: AbortSignal;
}

const closed = () => new DatabaseError({ message: 'The key-value client is closed' });

const any = (...signals: readonly (AbortSignal | undefined)[]) =>
  AbortSignal.any(signals.filter((signal) => signal !== undefined));

/** One client over its own connection; with `database`, that connection acts on that logical database. */
async function connectClient(
  driver: KeyValueDriver,
  outputs: Outputs,
  from: Owner,
  database?: number,
): Promise<AsyncDisposable> {
  const owner = new AbortController();
  // Aborted before anything closes, unlike `owner`: whatever is still opening is refused.
  const leaving = new AbortController();
  const stopped = any(from.signal, owner.signal);
  const closing = any(stopped, from.closing, leaving.signal);
  const opened = await session<KeyValueConnection>(driver, outputs, stopped);
  // Subscriptions and derived clients live in this scope, so they close before the connection.
  const scope = Scope.makeUnsafe();
  const close = Effect.promise(() => {
    owner.abort(closed());
    return Promise.resolve(opened[Symbol.asyncDispose]());
  });
  let disposing: Promise<void> | undefined;
  const dispose = () => {
    leaving.abort(closed());
    return (disposing ??= Effect.runPromise(
      Scope.close(scope, Exit.void).pipe(Effect.ensuring(close)),
    ));
  };
  if (database !== undefined)
    await select(opened, database).catch(async (error: unknown) => {
      await dispose();
      throw error;
    });
  const open = (next: number) => connectClient(driver, outputs, { signal: stopped, closing }, next);
  const client = {
    ...keyCommands(opened),
    ...pubsubCommands(opened, { stopped, closing, parent: scope }),
    database: derivedDatabases(opened, open, scope),
    [Symbol.asyncDispose]: dispose,
  };
  return client;
}

/**
 * Opens typed access to a key-value store through its driver.
 *
 * @param driver - The technology of the store.
 * @param outputs - The outputs of the acquired resource, such as `url`.
 * @param options - `signal` is the owner's: aborting it closes the client and everything it opened,
 * and what was waiting rejects with its reason.
 * @returns A connected client that offers what the driver can do; disposing it closes the connection.
 * @throws If the driver cannot connect; the message is the driver's.
 * @remarks Keys, values, patterns, limits, database numbers and lifetimes are checked here, before
 * the driver is called.
 */
export function keyValueClient<C extends KeyValueConnection>(
  driver: KeyValueDriver<C>,
  outputs: Readonly<Record<string, string>>,
  options?: { readonly signal?: AbortSignal },
): Promise<KeyValueClient<C>>;
export function keyValueClient(
  driver: KeyValueDriver,
  outputs: Outputs,
  options: { readonly signal?: AbortSignal } = {},
): Promise<unknown> {
  return connectClient(driver, outputs, { signal: options.signal });
}
