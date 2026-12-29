import { randomUUID } from 'node:crypto';
import { Effect } from 'effect';
import { createCliRuntime } from '../../docker/cli';
import { dockerSocket, startReaper } from '../../docker/reaper';

/** The message with its cause: the runtime only says there what Docker answered. */
function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause === undefined ? error.message : `${error.message}: ${reasonOf(error.cause)}`;
}

const start = Effect.suspend(() => {
  const id = randomUUID();
  return Effect.tryPromise({
    // Its own deadline, not a session's: cancelling one session must not fail the others.
    try: async () => {
      await startReaper(createCliRuntime(), {
        socket: dockerSocket(),
        process: id,
        signal: AbortSignal.timeout(60_000),
      });
      return id;
    },
    catch: reasonOf,
  });
}).pipe(
  // Compose has no option to opt out, so a stack starts without a reaper rather than not at all.
  Effect.catch((reason) =>
    Effect.sync(() => {
      process.emitWarning(
        `A killed run can leave Compose containers behind: the container reaper could not start: ${reason}`,
      );
      return undefined;
    }),
  ),
);

let started: Promise<string | undefined> | undefined;

/**
 * Starts the reaper of this process's Compose stacks, once; a failure is not retried.
 *
 * @returns The `tinfra.process` id the reaper watches, or `undefined` if it could not start.
 */
export function composeReaper(): Promise<string | undefined> {
  started ??= Effect.runPromise(start);
  return started;
}
