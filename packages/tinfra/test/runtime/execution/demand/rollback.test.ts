import { expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';
import { ref } from '../../../../src/runtime/resources';
import type { Resource } from '../../../../src/runtime/resources';

interface Steps {
  readonly needs?: Resource;
  readonly ready?: () => unknown;
  readonly release?: () => unknown;
}

function resource(name: string, events: string[], steps: Steps = {}): Resource {
  return {
    kind: 'test',
    config: {},
    inputs: steps.needs ? { base: ref(steps.needs, 'url') } : {},
    provider: {
      kind: 'test',
      ownership: 'owned',
      outputs: ['url'],
      acquire: async () => ({
        outputs: { url: name },
        ready: async () => {
          await steps.ready?.();
        },
        release: async () => {
          events.push(`release ${name}`);
          await steps.release?.();
        },
      }),
    },
  };
}

/** A promise and what settles it. */
function barrier() {
  let open!: () => void;
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { passed, open };
}

type Name = 'first' | 'second';

/** A release that tells when it is `entered` and `left`, and ends once `open` is called. */
function held(name: Name, events: string[]) {
  const entered = barrier();
  const finish = barrier();
  const left = barrier();
  const release = async () => {
    entered.open();
    await finish.passed;
    events.push(`released ${name}`);
    left.open();
  };
  return { release, entered: entered.passed, open: finish.open, left: left.passed };
}

it.each<{ ends: Name; other: Name }>([
  { ends: 'first', other: 'second' },
  { ends: 'second', other: 'first' },
])(
  'keeps a shared dependency while a failed dependent releases, when the $ends release ends first',
  async ({ ends, other }) => {
    const events: string[] = [];
    const releases = { first: held('first', events), second: held('second', events) };
    const db = resource('db', events);
    const first = resource('first', events, {
      needs: db,
      ready: () => Promise.reject(new Error('first failed')),
      release: releases.first.release,
    });
    // Fails only once the release of the other one is under way.
    const second = resource('second', events, {
      needs: db,
      ready: async () => {
        await releases.first.entered;
        throw new Error('second failed');
      },
      release: releases.second.release,
    });
    await using lab = await tinfra
      .bind('db', db)
      .bind('first', first)
      .bind('second', second)
      .start({ needs: [] });

    const outcomes = Promise.allSettled([lab.get('first'), lab.get('second')]);
    await releases.second.entered;
    releases[ends].open();
    await releases[ends].left;
    // Whatever the end of that release lets go has been released by the next turn.
    await new Promise((resolve) => setImmediate(resolve));
    const meanwhile = [...events];
    // Opened before anything is asserted: a failure leaves nothing waiting.
    releases[other].open();
    const settled = await outcomes;

    expect(meanwhile).not.toContain('release db');
    expect(settled).toMatchObject([
      { status: 'rejected', reason: { id: 'first', cause: { message: 'first failed' } } },
      { status: 'rejected', reason: { id: 'second', cause: { message: 'second failed' } } },
    ]);
    expect(events).toEqual([
      'release first',
      'release second',
      `released ${ends}`,
      `released ${other}`,
      'release db',
    ]);
  },
);
