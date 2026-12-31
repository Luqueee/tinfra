import { expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';
import { ref } from '../../../../src/runtime/resources';
import type { Resource } from '../../../../src/runtime/resources';
import { carried } from './evidence';

interface Steps {
  readonly needs?: Resource;
  /** Rejects when the lease dies. */
  readonly failed?: Promise<never>;
  /** What its release rejects with. */
  readonly stuck?: Error;
}

function resource(name: string, events: string[], steps: Steps = {}): Resource {
  return {
    kind: 'test',
    config: {},
    inputs: steps.needs ? { in: ref(steps.needs, 'url') } : {},
    provider: {
      kind: 'test',
      ownership: 'owned',
      outputs: ['url'],
      acquire: async () => {
        events.push(`acquire:${name}`);
        return {
          outputs: { url: name },
          ...(steps.failed ? { failed: steps.failed } : {}),
          ready: async () => {},
          release: async () => {
            events.push(`release:${name}`);
            if (steps.stuck) throw steps.stuck;
          },
        };
      },
    },
  };
}

const unset = (): void => {};

/** A promise that the test settles. */
function gate<T>() {
  let resolve: (value: T) => void = unset;
  let reject: (reason: Error) => void = unset;
  const promise = new Promise<T>((pass, fail) => {
    resolve = pass;
    reject = fail;
  });
  return {
    promise,
    open: (value: T) => resolve(value),
    fail: (reason: Error) => reject(reason),
  };
}

it.each([
  { outcome: 'answers that it was used', answers: true, timeoutMs: 30_000 },
  // The death is delivered before any timer can fire, so a short deadline does not race it.
  { outcome: 'misses its deadline', answers: false, timeoutMs: 20 },
])(
  'fails a run whose checked dependency dies while its check runs and then $outcome',
  async ({ answers, timeoutMs }) => {
    const events: string[] = [];
    const death = new Error('db died');
    const stuck = new Error('db could not be removed');
    const lease = gate<never>();
    const entered = gate<void>();
    const answer = gate<boolean>();
    const db = resource('db', events, { failed: lease.promise, stuck });
    const used = () => {
      events.push('check:db');
      entered.open();
      return answer.promise;
    };
    const project = tinfra
      .bind('db', db, { expect: { used, timeoutMs } })
      .bind('api', resource('api', events, { needs: db }));

    const ended = project
      .run({ needs: [] }, async (_, { get }) => {
        await get('api');
        await get('api');
        events.push('callback done');
      })
      .then(
        () => 'the run succeeded',
        (error: unknown) => error,
      );
    await Promise.race([entered.promise, ended]);
    // Once, after the callback, with what it checks still up.
    expect(events).toEqual(['acquire:db', 'acquire:api', 'callback done', 'check:db']);
    lease.fail(death);
    if (answers) answer.open(true);

    expect(carried(await ended)).toEqual(expect.arrayContaining([death, stuck]));
    expect(events.slice(4)).toEqual(['release:api', 'release:db']);
  },
);
