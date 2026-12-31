import { Effect, Result } from 'effect';
import { combineFailures, TinfraError } from '../errors';
import { launch, stop, unstartable } from './command';

/** What a resource declares about preparing its database before anything depends on it. */
export interface DatabasePreparation {
  /**
   * A command that brings the database to its current schema, run on the host, with no shell, once
   * on each new database that Tinfra owns. With `history: 'migrator'` the command may also run on
   * data that can outlive the resource: it owns the history, the locking and the safe replay of what
   * it applies. Tinfra does not check that it does.
   */
  // Written inline: an alias that no entry exports cannot be named by a consumer's declarations.
  readonly migrate?:
    | readonly string[]
    | { readonly command: readonly string[]; readonly history: 'migrator' };
  /**
   * What the author of the resource guarantees about its data: `'new'`, a new disposable database
   * on every acquisition; `'retained'`, data that can outlive it. Without it the data is uncertain.
   */
  readonly data?: 'new' | 'retained';
}

/**
 * What a migration command receives to find the database: `DATABASE_URL`, the same parts in
 * `DATABASE_HOST`, `_PORT`, `_USER`, `_PASSWORD` and `_NAME`, and the libpq variables (`PGHOST`…)
 * for a PostgreSQL URL.
 */
export function migrationEnv(url: string): Record<string, string> {
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  if (parsed === undefined) return { DATABASE_URL: url };
  const [user, password, name] = [parsed.username, parsed.password, parsed.pathname.slice(1)].map(
    decodeURIComponent,
  );
  const parts = {
    DATABASE_HOST: parsed.hostname,
    DATABASE_PORT: parsed.port,
    DATABASE_USER: user ?? '',
    DATABASE_PASSWORD: password ?? '',
    DATABASE_NAME: name ?? '',
  };
  const postgres = parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:';
  return {
    DATABASE_URL: url,
    ...parts,
    ...(postgres
      ? {
          PGHOST: parts.DATABASE_HOST,
          PGPORT: parts.DATABASE_PORT,
          PGUSER: parts.DATABASE_USER,
          PGPASSWORD: parts.DATABASE_PASSWORD,
          PGDATABASE: parts.DATABASE_NAME,
        }
      : {}),
  };
}

/**
 * Refuses a migration given to a helper that used to take one, before anything is connected: it
 * would otherwise be left unrun.
 */
export function refuseMigration(helper: string, migration: unknown): void {
  if (migration === undefined) return;
  throw new TinfraError(
    'invalid_options',
    `${helper} takes no migration command any more: declare it as \`migrate\` on the resource`,
  );
}

/**
 * Runs a migration command on the host against a database that is up, and resolves when it exits 0.
 * The command gets {@link migrationEnv} and no input. It runs in its own process group, which a
 * cancel ends as a whole, so what a wrapper such as `npm run` started stops too.
 *
 * @param command - The program and its arguments.
 * @param url - The database to migrate.
 * @param options - `signal` stops the command; `cwd` is where it runs; `cleanupTimeoutMs` is all
 * the time stopping it may take, killing it included.
 * @throws `migration_failed` when it cannot start or exits otherwise; the reason of `signal` when
 * it aborts, once the command and everything it started has ended. When that end is not confirmed
 * in time, the reason and why, combined.
 */
export async function runMigration(
  command: readonly string[],
  url: string,
  options: {
    readonly signal: AbortSignal;
    readonly cwd?: string;
    readonly cleanupTimeoutMs: number;
  },
): Promise<void> {
  const { signal, cwd, cleanupTimeoutMs } = options;
  signal.throwIfAborted();
  /** Why the command may outlive the abort: kept aside, so the interruption cannot hide it. */
  const unstopped: unknown[] = [];
  const program = Effect.acquireUseRelease(
    Effect.try({ try: () => launch(command, migrationEnv(url), cwd), catch: unstartable }),
    ({ ended }) =>
      Effect.flatMap(
        Effect.promise(() => ended),
        (failed) => (failed ? Effect.fail(failed) : Effect.void),
      ),
    (running) => {
      running.detach();
      if (!signal.aborted) return Effect.void;
      return Effect.promise(() =>
        stop(running, cleanupTimeoutMs).catch((error: unknown) => void unstopped.push(error)),
      );
    },
  );
  const result = await Effect.runPromise(Effect.result(program), { signal }).catch(
    (error: unknown) => {
      if (!signal.aborted) throw error;
      return Result.fail(signal.reason);
    },
  );
  if (unstopped.length > 0) throw combineFailures([signal.reason, ...unstopped]);
  if (Result.isFailure(result)) throw result.failure;
}
