import { Effect, Exit, Scope } from 'effect';
import type { KeyValueClient } from './model';
import type { KeyValueConnection, KeyValueDriver } from './driver';
import { keyCommands } from './commands';
import type { Opened } from './commands';
import { pubsubCommands } from './pubsub/commands';
import { DatabaseError } from '../relational/errors';
import { viewable } from '../view';
import { combineFailures } from '../../errors';
import { attempt, onDemand, refuse, session, settle } from '../relational/open';
import type { Opener } from '../relational/open';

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

/** What a client lends to the clients it derives: where they live and when it starts to close. */
interface Parent {
  readonly scope: Scope.Closeable;
  readonly closing: AbortSignal;
}

/**
 * The `database(n)` clients of one client: one connection per number while anyone holds it, closed
 * by its last handle or with the client that made it.
 */
function derivedDatabases(
  opened: Opened,
  open: (database: number) => Promise<AsyncDisposable>,
  { scope, closing }: Parent,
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
    closing.throwIfAborted();
    const shared = derived.get(database) ?? share(database);
    shared.holders += 1;
    const client = await shared.client;
    // It may have connected after the parent began to close, which closes it: nobody gets it.
    closing.throwIfAborted();
    return holder(client, shared);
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
  /** How the first connection is opened; one a client derives is always opened at once. */
  readonly opener?: Opener;
}

const closed = () => new DatabaseError({ message: 'The key-value client is closed' });

const any = (...signals: readonly (AbortSignal | undefined)[]) =>
  AbortSignal.any(signals.filter((signal) => signal !== undefined));

/** Selects `database`; a refusal closes the connection and stays the first failure. */
const selectOrClose = (opened: Opened, database: number) =>
  Effect.tryPromise({ try: () => select(opened, database), catch: (error) => error }).pipe(
    Effect.catch((error) =>
      Effect.promise(() =>
        opened[Symbol.asyncDispose]().then(
          () => [],
          (failure: unknown) => [failure],
        ),
      ).pipe(Effect.flatMap((cleanup) => Effect.fail(combineFailures([error, ...cleanup])))),
    ),
  );

/** How a connection is opened: by whose controller, and for which client that derives it. */
interface Opening {
  readonly opener: Opener;
  readonly owner: AbortController;
  readonly stopped: AbortSignal;
  readonly deriving?: AbortSignal | undefined;
}

/**
 * The connection of a client, on `database` when given. The client that derives it waits for it, so
 * that client beginning to close cancels what is still opening here, and nothing once it is open.
 */
function openConnection(
  driver: KeyValueDriver,
  outputs: Outputs,
  { opener, owner, stopped, deriving }: Opening,
  database?: number,
): Promise<Opened> {
  const abandon = () => owner.abort(closed());
  const opening = Effect.gen(function* () {
    yield* Effect.acquireRelease(
      Effect.sync(() => deriving?.addEventListener('abort', abandon, { once: true })),
      () => Effect.sync(() => deriving?.removeEventListener('abort', abandon)),
    );
    const opened = yield* Effect.tryPromise({
      try: () => opener<KeyValueConnection>(driver, outputs, stopped),
      catch: (error) => error,
    });
    if (database !== undefined) yield* selectOrClose(opened, database);
    return opened;
  });
  return settle(Effect.scoped(opening));
}

/** The signals of one face of a connection: the client itself, or a view of it. */
interface Face {
  /** Aborted by the face once its subscriptions and derived clients are closed. */
  readonly owner: AbortController;
  /** Aborted by whoever ends the face: what waits rejects with its reason. */
  readonly stopped: AbortSignal;
  /** Aborted as soon as the owner of the face starts to close. */
  readonly closing: AbortSignal | undefined;
}

/** The client of one face; disposing it closes what it opened, then `opened`. */
function faceOf(
  driver: KeyValueDriver,
  outputs: Outputs,
  opened: Opened,
  { owner, stopped, closing: told }: Face,
): AsyncDisposable {
  // Aborted before anything closes, unlike `owner`: whatever is still opening is refused.
  const leaving = new AbortController();
  const closing = any(stopped, told, leaving.signal);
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
  const open = (next: number) => connectClient(driver, outputs, { signal: stopped, closing }, next);
  return {
    ...keyCommands(opened),
    ...pubsubCommands(opened, { stopped, closing, parent: scope }),
    database: derivedDatabases(opened, open, { scope, closing }),
    [Symbol.asyncDispose]: dispose,
  } as AsyncDisposable;
}

/** One client over its own connection; with `database`, that connection acts on that logical database. */
async function connectClient(
  driver: KeyValueDriver,
  outputs: Outputs,
  from: Owner,
  database?: number,
): Promise<AsyncDisposable> {
  const owner = new AbortController();
  const stopped = any(from.signal, owner.signal);
  const opening = { opener: from.opener ?? session, owner, stopped, deriving: from.closing };
  const opened = await openConnection(driver, outputs, opening, database);
  return viewable(opened, (own, until) => {
    const face = until ? new AbortController() : owner;
    return faceOf(driver, outputs, own, {
      owner: face,
      stopped: any(stopped, face.signal, until),
      closing: any(from.closing, until),
    });
  });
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

/** {@link keyValueClient} that connects when a test first uses it. */
export function onDemandKeyValueClient(
  driver: KeyValueDriver,
  outputs: Readonly<Record<string, string>>,
  { signal }: { readonly signal: AbortSignal },
): Promise<unknown> {
  return connectClient(driver, outputs, { signal, opener: onDemand });
}
