import { randomUUID } from 'node:crypto';
import { Effect } from 'effect';
import type { Topology } from '../../../../sources/compose/topology';
import { createCliRuntime } from '../../docker/cli';
import { dockerSocket, startReaper } from '../../docker/reaper';
import { composeEnv } from './cli';

/** The message with its cause: the runtime only says there what Docker answered. */
function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause === undefined ? error.message : `${error.message}: ${reasonOf(error.cause)}`;
}

let warned = false;

// Compose has no option to opt out, so a stack starts without a reaper rather than not at all.
function warn(reason: string): undefined {
  if (warned) return;
  warned = true;
  process.emitWarning(
    `A killed run can leave Compose containers behind: the container reaper could not start: ${reason}`,
  );
}

const start = Effect.suspend(() => {
  const id = randomUUID();
  return Effect.tryPromise({
    try: async (signal) => {
      await startReaper(createCliRuntime(), {
        socket: dockerSocket(),
        process: id,
        signal,
      });
      return id;
    },
    catch: reasonOf,
  });
}).pipe(
  // Its own deadline, not a session's: cancelling one session must not fail the others. It does not
  // wait for a hanging `docker run`: the runtime removes that container if it ever starts.
  Effect.timeoutOrElse({
    duration: '60 seconds',
    orElse: () => Effect.fail('Docker did not start it in 60 s'),
  }),
  Effect.catch((reason) => Effect.sync(() => warn(reason))),
);

let started: Promise<string | undefined> | undefined;

/**
 * Starts the reaper of this process's Compose stacks, once; a failure is not retried. A stack whose
 * `.env` or options choose another Docker daemon gets none: the reaper would watch the wrong one.
 *
 * @returns The `tinfra.process` id the reaper watches, or `undefined` if it could not start.
 */
export function composeReaper(topology: Topology): Promise<string | undefined> {
  const env: NodeJS.ProcessEnv = composeEnv(topology);
  const other = ['DOCKER_HOST', 'DOCKER_CONTEXT'].find(
    (key) => (env[key] || '') !== (process.env[key] || ''),
  );
  if (other !== undefined)
    return Promise.resolve(warn(`Compose and this process have a different ${other}`));
  started ??= Effect.runPromise(start);
  return started;
}
