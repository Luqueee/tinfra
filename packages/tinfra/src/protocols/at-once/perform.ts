import { randomBytes } from 'node:crypto';
import { Effect } from 'effect';
import { TinfraError } from '../../runtime/resources';
import { withoutId } from './compare';
import { brief } from './message';
import type { Operations, Reply, Round, Script, Seen } from './model';

const failure = (code: string) => (message: string, cause?: unknown) =>
  new TinfraError(code, message, cause === undefined ? undefined : { cause });

export const unjudged = failure('scenario_failed');
export const crashed = failure('operation_crashed');
export const broken = failure('neither_order');

/** A new id and the data that `given` creates for it. */
export const start = (script: Script, when: string) =>
  Effect.suspend(() => {
    const id = `t${randomBytes(6).toString('hex')}`;
    return Effect.tryPromise({
      try: async (): Promise<Round> => ({ id, data: await script.given?.(id) }),
      catch: (error) => unjudged(`\`given\` threw ${when}: ${brief(error, id)}`, error),
    });
  });

/**
 * A typed client answers with an object that has the `Response`, and does not throw when it is not
 * `ok`. The error that it throws has the `Response` in the same place.
 */
const answerOf = (seen: unknown) =>
  typeof seen === 'object' && seen !== null && 'response' in seen ? seen.response : seen;

const statusOf = ({ status }: Response) => ({ crashed: status >= 500, said: `got ${status}` });

function thrown(error: unknown, id: string) {
  const answer = answerOf(error);
  // With an `ok` status, what went wrong is in the error: a body that is not valid, for example.
  if (answer !== error && answer instanceof Response && !answer.ok) return statusOf(answer);
  // `fetch` throws a `TypeError` when there is no answer.
  return { crashed: error instanceof TypeError, said: `threw: ${brief(error, id)}` };
}

export const call = ([name, operation]: Operations[number], { id, data }: Round) =>
  Effect.promise(async (): Promise<Reply> => {
    try {
      const seen = answerOf(await operation(id, data));
      if (!(seen instanceof Response)) return { name, ok: true, crashed: false, said: 'got ok' };
      // Frees the connection without cutting an application that is still answering.
      if (!seen.bodyUsed) {
        await seen.arrayBuffer().catch((error: unknown) => {
          // A crash stays a crash when its body does not arrive.
          if (seen.status < 500) throw error;
        });
      }
      return { name, ok: seen.ok, ...statusOf(seen) };
    } catch (error) {
      return { name, ok: false, ...thrown(error, id), cause: error };
    }
  });

export const observe = (script: Script, { id, data }: Round) =>
  Effect.promise(async (): Promise<Seen> => {
    try {
      return { value: withoutId(await script.read(id, data), id) };
    } catch (error) {
      return { error: { said: brief(error, id), cause: error } };
    }
  });
