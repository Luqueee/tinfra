import type { StandardSchemaV1 } from '@standard-schema/spec';
import { Effect, Exit, Result, Scope } from 'effect';
import { isFields } from '../schema';
import { CardinalityError, ConstraintViolation, DatabaseError } from './errors';
import type { DatabaseFailure } from './errors';

/** Anything that opens a connection from the outputs of a resource: a driver of any family. */
export interface Connector<C extends AsyncDisposable> {
  connect(
    outputs: Readonly<Record<string, string>>,
    options: { readonly signal: AbortSignal },
  ): Promise<C>;
}

const portable = (cause: unknown): cause is DatabaseFailure =>
  ConstraintViolation.is(cause) || cause instanceof DatabaseError || CardinalityError.is(cause);

const failure = (cause: unknown): DatabaseFailure =>
  portable(cause)
    ? cause
    : new DatabaseError({
        message: cause instanceof Error ? cause.message : 'Database operation failed',
        cause,
      });

/**
 * Runs a driver call as an Effect that fails with the driver's message and keeps it as `cause`; a
 * failure that is already portable passes through.
 */
export const attempt = <A>(operation: () => Promise<A>) =>
  Effect.tryPromise({ try: operation, catch: failure });

/** A synchronous step that may throw, as a failure of the program instead of a defect. */
export const step = <A>(operation: () => A) => Effect.try({ try: operation, catch: failure });

/** Fails with a message that is the caller's own text. */
export const refuse = (message: string) => Effect.fail(new DatabaseError({ message }));

/**
 * Opens a connection that the enclosing scope closes. A failure while closing goes to `report`
 * instead of replacing the error of whatever ran on the connection.
 */
export function open<C extends AsyncDisposable>(
  driver: Connector<C>,
  outputs: Readonly<Record<string, string>>,
  signal: AbortSignal,
  report: (error: DatabaseFailure) => void,
) {
  return Effect.acquireRelease(
    attempt(() => driver.connect(outputs, { signal })),
    (connection: C) =>
      attempt(async () => {
        await connection[Symbol.asyncDispose]();
      }).pipe(Effect.catch((error) => Effect.sync(() => report(error)))),
  );
}

/** Runs the program at the edge: a failure rejects as it is, cancellation with the signal. */
export async function settle<A>(
  program: Effect.Effect<A, unknown>,
  signal?: AbortSignal,
): Promise<A> {
  const result = await Effect.runPromise(Effect.result(program), signal ? { signal } : undefined);
  if (Result.isFailure(result)) throw result.failure;
  return result.success;
}

/** The connection one client holds. */
export interface Session<C> extends AsyncDisposable {
  /**
   * Runs on the connection, unless the client is closed or cancelled. `until` ends only this wait:
   * the connection stays open.
   */
  run<A>(
    program: (connection: C) => Effect.Effect<A, DatabaseFailure>,
    until?: AbortSignal,
  ): Promise<A>;
}

/** Runs a program until `stopped` aborts, which every waiting call hears at once. */
const guarded =
  (stopped: AbortSignal) =>
  async <A>(program: Effect.Effect<A, DatabaseFailure>) => {
    stopped.throwIfAborted();
    // A call may answer just as the signal fires: what arrives after it is not an answer, either way.
    const answer = await settle(program, stopped).catch((error: unknown) => {
      stopped.throwIfAborted();
      throw error;
    });
    stopped.throwIfAborted();
    return answer;
  };

/**
 * The connection of a client, opened by its first call, and closed once: on disposal, or as soon as
 * `signal` aborts, which is how a statement in flight is cancelled. A statement that is waiting when
 * either happens rejects at once, even if the driver never answers it. A client nobody uses loads
 * no library and reaches no server.
 */
function lazySession<C extends AsyncDisposable>(
  driver: Connector<C>,
  outputs: Readonly<Record<string, string>>,
  signal: AbortSignal,
): Session<C> & { connect(): Promise<C> } {
  const closed = new AbortController();
  const stopped = AbortSignal.any([signal, closed.signal]);
  const scope = Effect.runSync(Scope.make());
  const failures: DatabaseFailure[] = [];
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= settle(Scope.close(scope, Exit.void)));
  const guard = guarded(stopped);
  let connecting: Promise<C> | undefined;
  let connection: C | undefined;
  // Each attempt has its own scope: a refused one is released and forgotten, so the next call dials.
  const dial = async () => {
    const acquisition = Effect.runSync(Scope.fork(scope));
    const opening = open(driver, outputs, stopped, (error) => failures.push(error));
    const made = await guard(Scope.provide(opening, acquisition)).catch(async (error: unknown) => {
      await settle(Scope.close(acquisition, Exit.void));
      connecting = undefined;
      throw error;
    });
    connection = made;
    return made;
  };
  const connect = () => (connecting ??= dial());
  stopped.addEventListener('abort', () => void close(), { once: true });
  return {
    connect,
    run(program, until) {
      const answer = until ? guarded(AbortSignal.any([stopped, until])) : guard;
      if (connection) return answer(program(connection));
      // A consumer that ends stops waiting for the connection, which the others still get.
      const dialled = until ? answer(attempt(connect)) : connect();
      return dialled.then((made) => answer(program(made)));
    },
    async [Symbol.asyncDispose]() {
      closed.abort(new DatabaseError({ message: 'The database client is closed' }));
      // What is still connecting is released before this resolves.
      await connecting?.catch(() => undefined);
      // Every caller waits for the one close; only the first hears of its failure.
      await close();
      const failed = failures.shift();
      if (failed) throw failed;
    },
  };
}

/** How a client gets its connection: at once, or with its first call. */
export type Opener = <C extends AsyncDisposable>(
  driver: Connector<C>,
  outputs: Readonly<Record<string, string>>,
  signal: AbortSignal,
) => Promise<Session<C>>;

/** A connection that is open when this resolves. */
export const session: Opener = async (driver, outputs, signal) => {
  signal.throwIfAborted();
  const opened = lazySession(driver, outputs, signal);
  await opened.connect();
  // The signal may fire between the last look and this line: nobody gets a closed client.
  if (signal.aborted) {
    await opened[Symbol.asyncDispose]();
    signal.throwIfAborted();
  }
  return opened;
};

/** A connection that the first call of the client opens. */
export const onDemand: Opener = async (driver, outputs, signal) =>
  lazySession(driver, outputs, signal);

const location = (issue: StandardSchemaV1.Issue) =>
  issue.path?.map((part) => String(typeof part === 'object' ? part.key : part)).join('.') ?? '';

/**
 * Validates one value with a Standard Schema and gives back its output. The message of a failure
 * says where, never what: the messages of a schema may quote the value, so they stay in `cause`.
 * A caller that is interrupted stops waiting for a validator that has not answered.
 *
 * @param what - Names the value in the message, such as `row 2` or `a document of users`.
 */
export const validated = (schema: StandardSchemaV1, value: unknown, what: string) =>
  Effect.tryPromise({
    try: async () => schema['~standard'].validate(value),
    catch: (cause) =>
      new DatabaseError({ message: `The schema failed while validating ${what}`, cause }),
  }).pipe(
    Effect.flatMap((result) => {
      if (!result.issues) return Effect.succeed(result.value);
      const where = [...new Set(result.issues.map(location).filter(Boolean))].join(', ');
      return Effect.fail(
        new DatabaseError({
          message: `${what} does not match its schema${where && ` at ${where}`}`,
          cause: result.issues,
        }),
      );
    }),
  );

/**
 * The only match of a selection that asked for two.
 *
 * @param what - Names the entry in the message, such as `row of invoices`.
 * @param where - The filter, of which only the field names are reported.
 */
export function single<T>(found: readonly T[], what: string, where: unknown): T {
  const [only, second] = found;
  if (only !== undefined && second === undefined) return only;
  const fields = isFields(where) ? Object.keys(where) : [];
  throw new CardinalityError(
    only === undefined ? 'no_match' : 'multiple_matches',
    `${only === undefined ? 'No' : 'More than one'} ${what} matches${fields.length ? ` the filter on ${fields.join(', ')}` : ''}`,
  );
}
