import { randomUUID } from 'node:crypto';
import { Effect, Result } from 'effect';
import { refuseMigration } from '../../../databases';
import type { IsolatingSpec } from '../../../databases';
import { TinfraError } from '../../../errors';
import { cleanupTimeoutOf, combineFailures } from '../..';
import type { Isolation } from '../..';

type Outputs = Readonly<Record<string, string>>;

const tag = (id: string) => id.replaceAll('-', '').slice(0, 16);
const call = <A>(operation: () => Promise<A>) =>
  Effect.tryPromise({ try: operation, catch: (cause) => cause });

/**
 * Removes copies. `signal` interrupts the removal at the deadline, but one that starts after it
 * still runs: the databases must go anyway.
 */
function removal<A, E>(program: Effect.Effect<A, E>, signal: AbortSignal): Promise<A> {
  return settle(program, signal.aborted ? undefined : signal);
}

/** Runs an Effect at the edge: its failure rejects as it is, and `signal` interrupts it. */
async function settle<A, E>(program: Effect.Effect<A, E>, signal?: AbortSignal): Promise<A> {
  const result = await Effect.runPromise(Effect.result(program), signal ? { signal } : undefined);
  if (Result.isFailure(result)) throw result.failure;
  return result.success;
}

function serverOf(spec: { readonly name: string }, outputs: Outputs): string {
  const url = outputs['url'];
  if (url === undefined)
    throw new TinfraError('missing_output', `A ${spec.name} resource needs a url`);
  return url;
}

function templateOf(outputs: Outputs): string {
  const template = outputs['template'];
  if (template === undefined)
    throw new TinfraError('missing_output', 'The host did not prepare this database for isolation');
  return template;
}

/** Uses a connection to the maintenance database; the scope closes it on success, failure and interruption. */
function withAdmin<Conn, A>(
  spec: IsolatingSpec<Conn>,
  server: string,
  use: (admin: Conn) => Effect.Effect<A, unknown>,
) {
  return Effect.scoped(
    Effect.gen(function* () {
      const url = spec.isolation.adminUrl(server);
      const admin = yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: (signal) => spec.connect({ url }, { signal }),
          catch: (cause) => cause,
        }),
        (connection) => Effect.promise(() => spec.close(connection).catch(() => undefined)),
      );
      return yield* use(admin);
    }),
  );
}

/** Drops every database whose name starts with `prefix`. */
const sweep = <Conn>(spec: IsolatingSpec<Conn>, server: string, prefix: string) =>
  withAdmin(spec, server, (admin) =>
    Effect.gen(function* () {
      for (const name of yield* call(() => spec.isolation.list(admin, prefix)))
        yield* call(() => spec.isolation.drop(admin, name));
    }),
  );

/** The URLs of the copies that still exist: the ones kept after a failure, or left by a dead worker. */
const remaining = <Conn>(spec: IsolatingSpec<Conn>, server: string, prefix: string) =>
  withAdmin(spec, server, (admin) =>
    call(() => spec.isolation.list(admin, prefix)).pipe(
      Effect.map((names) =>
        names
          .filter((name) => name !== `${prefix}template`)
          .map((name) => spec.isolation.databaseUrl(server, name)),
      ),
    ),
  ).pipe(Effect.timeout('30 seconds'));

function prepareTemplate<Conn>(
  spec: IsolatingSpec<Conn>,
  server: string,
  prefix: string,
  cleanupTimeoutMs: number,
) {
  const build = withAdmin(spec, server, (admin) =>
    Effect.gen(function* () {
      yield* call(() => spec.isolation.check(admin));
      yield* call(() => spec.isolation.createTemplate(admin, `${prefix}template`));
    }),
  );
  // A half-built template is removed before the original failure is reported, with what failed to go.
  const discard = sweep(spec, server, prefix).pipe(Effect.timeout(cleanupTimeoutMs));
  return build.pipe(
    Effect.catch((failure) =>
      Effect.result(discard).pipe(
        Effect.flatMap((gone) =>
          Effect.fail(Result.isFailure(gone) ? combineFailures([failure, gone.failure]) : failure),
        ),
      ),
    ),
    Effect.onInterrupt(() => Effect.ignore(discard)),
  );
}

function forkOf<Conn>(spec: IsolatingSpec<Conn>): Isolation['fork'] {
  return async (outputs, { signal }) => {
    const server = serverOf(spec, outputs);
    const template = templateOf(outputs);
    const name = `${template.slice(0, -'template'.length)}${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    await settle(
      withAdmin(spec, server, (admin) => call(() => spec.isolation.copy(admin, template, name))),
      signal,
    );
    const shared = Object.entries(outputs).filter(([key]) => key !== 'template');
    return {
      outputs: { ...Object.fromEntries(shared), url: spec.isolation.databaseUrl(server, name) },
      keep: () => spec.isolation.databaseUrl(server, name),
      release: async ({ signal: cleanup }) => {
        await removal(
          withAdmin(spec, server, (admin) => call(() => spec.isolation.drop(admin, name))),
          cleanup,
        );
      },
    };
  };
}

/**
 * Gives each test or test file its own database, copied from a template that is prepared once per
 * session and binding; see `Resource.isolation`. The `migrate` of the resource runs on that
 * template, before anything copies it.
 *
 * @typeParam Conn - The native connection of the technology.
 * @param spec - The technology; its `isolation` provides the four operations that differ.
 * @returns The isolation port of a resource.
 * @remarks Every database it creates starts with `tinfra_<session>_`, so everything left behind by a
 * worker that died is dropped when the session ends. It never drops a database it did not create
 * and its messages never include the connection URL.
 */
export function relationalIsolation<Conn>(spec: IsolatingSpec<Conn>): Isolation;
export function relationalIsolation<Conn>(spec: IsolatingSpec<Conn>, removed?: unknown): Isolation {
  refuseMigration('relationalIsolation', removed);
  return {
    keeps: true,
    async prepare(outputs, context) {
      const { session, signal } = context;
      const server = serverOf(spec, outputs);
      // Its own names, also when another binding of the session prepares on the same server.
      const prefix = `tinfra_${tag(session)}_${randomUUID().slice(0, 8)}_`;
      await settle(prepareTemplate(spec, server, prefix, cleanupTimeoutOf(context)), signal);
      return {
        outputs: { ...outputs, template: `${prefix}template` },
        release: ({ signal: cleanup }) => removal(sweep(spec, server, prefix), cleanup),
        kept: () => settle(remaining(spec, server, prefix)),
      };
    },
    templateUrl: (prepared) =>
      spec.isolation.databaseUrl(serverOf(spec, prepared), templateOf(prepared)),
    fork: forkOf(spec),
  };
}
