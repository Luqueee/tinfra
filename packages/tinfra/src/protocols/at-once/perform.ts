import { randomBytes } from 'node:crypto';
import { Effect } from 'effect';
import { TinfraError } from '../../runtime/errors';
import { drain, outcomeOf, responseOf } from '../checks';
import type { Outcome } from '../checks';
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

/** A crash is a status of 500 or more, or a call that the client says got no response. */
const statusOf = ({ kind, label }: Outcome) => ({
  crashed: kind === 'crashed' || kind === 'transport',
  said: label,
});

function thrown(error: unknown, id: string) {
  const outcome = outcomeOf(error, true);
  if (outcome.kind !== 'unclassified') return statusOf(outcome);
  // `fetch` throws a `TypeError` when there is no answer.
  return { crashed: error instanceof TypeError, said: `threw: ${brief(error, id)}` };
}

export const call = ([name, operation]: Operations[number], { id, data }: Round) =>
  Effect.promise(async (): Promise<Reply> => {
    try {
      const value = await operation(id, data);
      const response = responseOf(value);
      if (response) await drain(response);
      const outcome = outcomeOf(value, false);
      return { name, ok: outcome.kind === 'accepted', ...statusOf(outcome) };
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
