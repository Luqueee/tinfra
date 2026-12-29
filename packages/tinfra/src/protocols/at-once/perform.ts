import { randomBytes } from 'node:crypto';
import { Effect } from 'effect';
import { TinfraError } from '../../runtime/resources';
import { withoutId } from './compare';
import { brief } from './message';
import type { Operations, Reply, Round, Script, Seen } from './model';

export const unjudged = (message: string, cause?: unknown) =>
  new TinfraError('scenario_failed', message, cause === undefined ? undefined : { cause });

/** A new id and the data that `given` creates for it. */
export const start = (script: Script, when: string) =>
  Effect.suspend(() => {
    const id = `t${randomBytes(6).toString('hex')}`;
    return Effect.tryPromise({
      try: async (): Promise<Round> => ({ id, data: await script.given?.(id) }),
      catch: (error) => unjudged(`\`given\` threw ${when}: ${brief(error, id)}`, error),
    });
  });

/** A typed client answers with an object that has the `Response`, and does not throw when it is not `ok`. */
const answerOf = (seen: unknown) =>
  typeof seen === 'object' && seen !== null && 'response' in seen ? seen.response : seen;

export const call = ([name, operation]: Operations[number], { id, data }: Round) =>
  Effect.promise(async (): Promise<Reply> => {
    try {
      const seen = answerOf(await operation(id, data));
      if (!(seen instanceof Response)) return { name, ok: true, said: 'got ok' };
      // Frees the connection without cutting an application that is still answering.
      if (!seen.bodyUsed) await seen.arrayBuffer();
      return { name, ok: seen.ok, said: `got ${seen.status}` };
    } catch (error) {
      return { name, ok: false, said: `threw: ${brief(error, id)}`, cause: error };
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
