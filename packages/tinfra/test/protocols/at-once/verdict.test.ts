import { describe, expect, it } from 'vitest';
import { atOnce } from '../../../src/protocols/at-once';
import { counted, failure, page, pause, team } from './apps';

describe.concurrent('atOnce', () => {
  it('fails when both of the last two members leave', async () => {
    const error = await failure(atOnce(team({ locked: false })));
    expect(error.code).toBe('neither_order');
    expect(error.message).toContain('`ana leaves` and `leo leaves`');
    expect(error.message).toContain('ana leaves: got 200');
    expect(error.message).toContain('leo leaves: got 200');
    expect(error.message).toContain('`leo leaves` is refused in that order');
    expect(error.message).toContain("value: expected [ 'leo' ], got []");
    expect(error.message).not.toContain('`read` returned');
    const [message, trace] = error.stack?.split(error.message) ?? [];
    expect(message).toBe('TinfraError: ');
    expect(trace).toMatch(/^\n +at .*verdict\.test\.ts/);
  });

  it('passes when the application protects the rule', async () => {
    await expect(atOnce({ ...team({ locked: true }), tries: 5 })).resolves.toBeUndefined();
  });

  it('fails when both edits are accepted and one is lost, at the first such attempt', async () => {
    const { count, scenario } = counted(page({ merges: false }));
    const error = await failure(atOnce(scenario));
    expect(error.code).toBe('neither_order');
    expect(error.message).toMatch(/expected '(Plan|Hello)', got '(Draft)?'/);
    const attempt = Number(/attempt (\d+) of 100/.exec(error.message)?.[1]);
    await pause(100);
    expect(count.given).toBe(4 + attempt);
  });

  it('passes when the edits are merged, after the number of attempts asked for', async () => {
    const { count, scenario } = counted(page({ merges: true }));
    await atOnce({ ...scenario, tries: 3 });
    expect(count.given).toBe(4 + 3);
    expect(count.started).toBe(2 * (4 + 3));
    // Nothing was refused, so `read` ran once for each.
    expect(count.read).toBe(4 + 3);
  });

  it('allows both outcomes when one order refuses the second operation', async () => {
    await expect(
      atOnce({
        given: () => ({ project: true, tasks: 0 }),
        run: {
          'delete the project': (_, data) => {
            data.project = false;
            data.tasks = 0;
          },
          'add a task': (_, data) => {
            if (!data.project) return new Response(null, { status: 404 });
            data.tasks++;
            return new Response();
          },
        },
        read: (_, data) => ({ ...data }),
        tries: 5,
      }),
    ).resolves.toBeUndefined();
  });

  it('does not count the id of the attempt, and compares values that are not JSON', async () => {
    await expect(
      atOnce({
        given: (id) => `team-${id}`,
        run: { first: () => {}, second: () => {} },
        read: (id, name) => ({
          name,
          [name]: [{ id }],
          at: new Date(0),
          tags: new Set(['a']),
          owners: new Map([['ana', 1]]),
          none: undefined,
        }),
        tries: 2,
      }),
    ).resolves.toBeUndefined();
  });

  it('leaves it to `read` to wait for work that ends after the answer', async () => {
    await expect(
      atOnce({
        given: () => ({ done: [] as string[], work: Promise.resolve() }),
        run: {
          first: (_, job) => {
            job.work = Promise.all([job.work, pause(50)]).then(() => void job.done.push('first'));
          },
          second: (_, job) => {
            job.work = Promise.all([job.work, pause(50)]).then(() => void job.done.push('second'));
          },
        },
        read: async (_, job) => {
          await job.work;
          return job.done.length;
        },
        tries: 2,
      }),
    ).resolves.toBeUndefined();
  });
});

/** A 500 whose `response` is no longer there once its body is consumed. */
function unreadableOnceDrained() {
  const answer = new Response('down', { status: 500 });
  return {
    get response() {
      return answer.bodyUsed ? undefined : answer;
    },
  };
}

it('reads a `response` getter before the body is consumed', async () => {
  const scenario = {
    run: { first: unreadableOnceDrained, second: () => {} },
    read: () => 0,
    tries: 1,
  };
  const error = await failure(atOnce(scenario));
  expect(error.message).toContain('500');
});
