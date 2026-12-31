import { spawn } from 'node:child_process';
import { Effect } from 'effect';
import { migrationEnv } from '../../../databases';
import { TinfraError } from '../../../errors';

/**
 * Runs the migration command with the database URL and its parts in the environment (see
 * {@link migrationEnv}). Interrupting the program stops the child.
 */
export function migrate(command: readonly string[], url: string) {
  const [program, ...args] = command;
  if (program === undefined) return Effect.void;
  return Effect.callback<void, TinfraError>((resume) => {
    const stop = new AbortController();
    const child = spawn(program, args, {
      stdio: 'inherit',
      signal: stop.signal,
      env: { ...process.env, ...migrationEnv(url) },
    });
    child.once('error', (error) =>
      resume(Effect.fail(new TinfraError('migration_failed', error.message))),
    );
    child.once('exit', (code) =>
      resume(
        code === 0
          ? Effect.void
          : Effect.fail(
              new TinfraError('migration_failed', `Migration command exited with code ${code}`),
            ),
      ),
    );
    return Effect.sync(() => stop.abort());
  });
}
