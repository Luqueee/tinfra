import { Effect } from 'effect';
import type { Lease, Provider } from '../..';
import { logPath } from '../logs';
import type { ProcessConfig } from '../model';
import { launch, lease, settle } from '../provider';
import { isSocket } from '../readiness';
import { prepareDir, removeDir, waitSocket } from './directory';

/** Starts the process in its private directory; the directory goes when the process is released. */
function acquireSocket(
  config: ProcessConfig,
  inputs: Readonly<Record<string, string>>,
  context: { readonly id: string; readonly session: string; readonly signal: AbortSignal },
) {
  return Effect.gen(function* () {
    const prepared = yield* prepareDir(config, inputs);
    const { ready } = prepared.config;
    if (!isSocket(ready)) return yield* Effect.die('A socket service needs a socket probe');
    const log = logPath(context.session, context.id);
    const { child } = yield* Effect.tryPromise({
      try: () => launch({ ...prepared.config, log }, prepared.inputs, context.signal),
      catch: (error) => error,
    }).pipe(Effect.onError(() => removeDir(prepared.dir)));
    const owned = lease(child, { socket: ready.path, log }, (signal) =>
      settle(waitSocket(child, ready, context.id), signal),
    );
    const released: Lease<{ socket: string; log: string }> = {
      ...owned,
      // Not interrupted by `signal`: the process must be stopped even after the deadline.
      release: (options) =>
        Effect.runPromise(
          Effect.promise(() => owned.release(options)).pipe(
            Effect.ensuring(removeDir(prepared.dir)),
          ),
        ),
    };
    return released;
  });
}

/**
 * A process that listens on a Unix socket: it gets a private `{dir}` (with `files` in it), and is
 * ready once the socket accepts a connection. The directory is removed when the process stops.
 */
export const socketProvider: Provider<ProcessConfig, { socket: string; log: string }> & {
  readonly ownership: 'owned';
} = {
  kind: 'process',
  ownership: 'owned',
  outputs: ['socket', 'log'],
  acquire: (config, inputs, context) =>
    settle(acquireSocket(config, inputs, context), context.signal),
};
