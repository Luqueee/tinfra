import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { Effect, Option, Result } from 'effect';
import { TinfraError } from '../../../errors';
import type { SessionOutputs } from '../../../environment/types';
import { readConnection, readReply, route, version } from './protocol';

interface Post {
  readonly port: number;
  readonly token: string;
  readonly body: string;
}

/** `node:http` without an agent: a proxy of the environment must never see the token. */
const post = ({ port, token, body }: Post) =>
  Effect.callback<{ status: number; text: string }, TinfraError>((resume) => {
    // A host that is gone is a failed run: nothing is ever started in its place.
    const failed = (cause?: unknown) =>
      resume(
        Effect.fail(
          new TinfraError(
            'missing_resource',
            'The host of this run is not reachable: it stopped or the run ended',
            { cause },
          ),
        ),
      );
    const outgoing = request(
      {
        host: '127.0.0.1',
        port,
        path: route,
        method: 'POST',
        agent: false,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.once('error', failed);
        response.once('end', () => {
          if (!response.complete) return failed();
          const text = Buffer.concat(chunks).toString('utf8');
          return resume(Effect.succeed({ status: response.statusCode ?? 0, text }));
        });
      },
    );
    outgoing.once('error', failed);
    outgoing.end(body);
    return Effect.sync(() => void outgoing.destroy());
  });

function ask(connection: string, names: readonly string[]) {
  return Effect.gen(function* () {
    const host = Option.getOrUndefined(readConnection(connection));
    if (!host)
      return yield* Effect.fail(
        new TinfraError('missing_resource', 'This is not a connection of a Tinfra host'),
      );
    const id = randomUUID();
    const body = JSON.stringify({ version, run: host.run, request: id, names });
    const { status, text } = yield* post({ port: host.port, token: host.token, body });
    const reply = Option.getOrUndefined(readReply(text));
    if (status !== 200 || reply?.run !== host.run || reply.request !== id)
      return yield* Effect.fail(
        new TinfraError('missing_resource', `The host of this run refused the request (${status})`),
      );
    if ('error' in reply)
      return yield* Effect.fail(new TinfraError(reply.error.code, reply.error.message));
    return reply.outputs;
  });
}

/**
 * Asks the host for the outputs of `names` and of what they need, and waits for them. `signal` ends
 * the wait of this caller; what the host is starting goes on for the others.
 */
export async function askHost(
  connection: string,
  names: readonly string[],
  { signal }: { readonly signal?: AbortSignal } = {},
): Promise<SessionOutputs> {
  signal?.throwIfAborted();
  const result = await Effect.runPromise(
    Effect.result(ask(connection, names)),
    signal ? { signal } : undefined,
  ).catch((error: unknown) => {
    throw signal?.aborted ? signal.reason : error;
  });
  if (Result.isFailure(result)) throw result.failure;
  return result.success;
}
