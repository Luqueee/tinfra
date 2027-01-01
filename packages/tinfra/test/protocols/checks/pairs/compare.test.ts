import { setTimeout as pause } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { concurrency } from '../../../../src/protocols/checks';
import { answer } from '../fakes';
import { lastMember, rejection, teams } from './team';

const one = { one: undefined };
const given = () => 0;
const ok = () => answer(200);

describe('check.concurrency', () => {
  it('finds two departures that empty a team, and passes the protected one', async () => {
    const broken = await rejection(lastMember(teams('check-then-act')));
    expect(broken.report).toMatchObject({
      verdict: 'failed',
      violations: [{ evidence: 'neither_order', attempt: 1 }],
    });
    expect(broken.message).toContain('neither order leaves (attempt 1 of 8)');

    const team = teams('atomic');
    await expect(lastMember(team)).resolves.toMatchObject({ verdict: 'passed' });
    // Four orders and eight pairs, two calls each: nothing was sent again.
    expect(team.calls.count).toBe(24);
  });

  it('gives `read` each result by name, and finds a response that neither order gives', async () => {
    let open = 0;
    const check = concurrency({
      cases: one,
      given,
      run: {
        small: async () => {
          open += 1;
          await pause(15);
          return { total: open-- > 1 ? 0 : 1 };
        },
        large: async () => {
          open += 1;
          await pause(15);
          open -= 1;
          return 'large';
        },
      },
      read: ({ results }) => [results.small.total, results.large.toUpperCase()],
      attempts: 8,
    });
    expect((await rejection(check)).report).toMatchObject({
      violations: [{ evidence: 'neither_order' }],
    });
  });

  it('fails on a 500 that accepts and leaves what the 409 of an order does', async () => {
    let open = 0;
    let taken = new Set<unknown>();
    const take = async ({ id }: { id: string }) => {
      const sameTime = open++ > 0;
      await pause(10);
      open -= 1;
      if (!taken.has(id)) {
        taken.add(id);
        return answer(201);
      }
      return new Response(new ReadableStream({ start: (body) => body.error(new Error('cut')) }), {
        status: sameTime ? 500 : 409,
      });
    };
    const error = await rejection(
      concurrency({ cases: one, given, run: { a: take, b: take }, read: () => 1, attempts: 3 }),
    );
    const violations = error.report.verdict === 'failed' ? error.report.violations : [];
    // Every pair runs: the crash explains no difference, so nothing stops the check.
    expect(violations).toHaveLength(3);
    expect(violations[0]).toMatchObject({ evidence: 'operation_crashed', answer: 'got 500' });
    expect(error.message).toMatch(/got 500: the application crashed, in attempt \d of 3\./);
  });

  it('stops learning at a crash without concurrency', async () => {
    const calls: string[] = [];
    const error = await rejection(
      concurrency({
        cases: one,
        given,
        run: {
          a: () => (calls.push('a'), answer(200)),
          b: () => (calls.push('b'), answer(calls.length > 1 ? 500 : 200)),
        },
        read: () => 1,
      }),
    );
    expect(calls).toEqual(['a', 'b']);
    expect(error.message).toContain('in `a` then `b`, without sending both at once');
  });

  it('reports an error that an operation throws only under concurrency', async () => {
    let open = 0;
    const save = async () => {
      open += 1;
      await pause(10);
      if (open-- > 1) throw new Error('invariant broken');
      return answer(200);
    };
    const error = await rejection(
      concurrency({ cases: one, given, run: { a: save, b: save }, read: () => 1, attempts: 3 }),
    );
    expect(error.message).toContain('invariant broken');
  });
});

describe('check.concurrency, with what it cannot judge', () => {
  it('finds an empty collection that `read` asserts on', async () => {
    const team = teams('check-then-act');
    const error = await rejection(
      concurrency({
        cases: one,
        given: team.given,
        run: {
          ana: ({ data }) => team.leave(data, 'ana'),
          leo: ({ data }) => team.leave(data, 'leo'),
        },
        read: ({ data }) => {
          expect(team.left(data)).not.toEqual([]);
        },
        attempts: 3,
      }),
    );
    expect(error.report).toMatchObject({ violations: [{ evidence: 'neither_order' }] });
  });
  it.each([
    ['one operation', { a: ok }, 1, 'exactly two operations, and has 1'],
    ['three operations', { a: ok, b: ok, c: ok }, 1, 'exactly two operations, and has 3'],
    ['no attempts', { a: ok, b: ok }, 0, '`attempts` must be a positive integer'],
    ['attempts that cannot be planned', { a: ok, b: ok }, 2 ** 32, 'up to 10000, not 4294967296'],
  ])('rejects %s before doing anything', async (_, run, attempts, message) => {
    let prepared = 0;
    const check = concurrency({
      cases: one,
      given: () => (prepared += 1),
      run,
      read: () => 1,
      attempts,
    });
    await expect(check).rejects.toMatchObject({ code: 'scenario_failed' });
    await expect(check).rejects.toThrow(message);
    expect(prepared).toBe(0);
  });

  it('does not judge a value that differs between two runs of an order', async () => {
    let clock = 0;
    const check = concurrency({
      cases: one,
      given,
      run: { a: ok, b: ok },
      read: () => ({ updated: ++clock }),
    });
    await expect(check).rejects.toMatchObject({ code: 'scenario_failed' });
    await expect(check).rejects.toThrow('updated: 1 in one, 3 in the other');
  });

  it('does not judge a `Response` from `read`, or an operation refused in both orders', async () => {
    const opaque = concurrency({ cases: one, given, run: { a: ok, b: ok }, read: ok });
    await expect(opaque).rejects.toMatchObject({ code: 'scenario_failed' });
    const never = concurrency({
      cases: one,
      given,
      run: { a: ok, b: () => answer(401) },
      read: () => 1,
    });
    await expect(never).rejects.toThrow('`b` is refused in both orders');
  });
});
