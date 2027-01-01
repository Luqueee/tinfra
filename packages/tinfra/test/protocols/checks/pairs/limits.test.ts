// Real time on purpose: the engine measures how long calls take and enforces a time budget.
import { setTimeout as pause } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { concurrency } from '../../../../src/protocols/checks';
import { answer, fake, noResponse } from '../fakes';
import { lastMember, rejection, teams } from './team';

const one = { one: undefined };
const given = () => 0;
const ok = () => answer(200);
const slow = async () => {
  await pause(100);
  return answer(200);
};

describe('check.concurrency, when it cannot finish or hear an answer', () => {
  it('fails on a call without a response and names the code', async () => {
    let open = 0;
    const save = async () => {
      open += 1;
      await pause(10);
      if (open-- > 1) throw noResponse('connection_lost');
      return answer(200);
    };
    const error = await rejection(
      concurrency({ cases: one, given, run: { a: save, b: save }, read: () => 1, attempts: 1 }),
    );
    const violations = error.report.verdict === 'failed' ? error.report.violations : [];
    expect(violations.map(({ evidence }) => evidence)).toContain('connection_lost');
  });

  it('is incomplete, with the pairs that did not run, when the budget is too small', async () => {
    const error = await rejection(lastMember(teams('atomic'), { budget: { maxScenarios: 6 } }));
    expect(error.report).toMatchObject({ verdict: 'incomplete' });
    const results = error.report.scenarios.map(({ result }) => result);
    expect(results.filter((result) => result === 'passed')).toHaveLength(6);
    expect(results.filter((result) => result === 'not_started')).toHaveLength(6);
  });

  it('is incomplete when the time runs out before a difference shows', async () => {
    const check = concurrency({
      cases: one,
      given,
      run: { a: slow, b: ok },
      read: () => 1,
      budget: { timeoutMs: 150 },
    });
    expect((await rejection(check)).report.verdict).toBe('incomplete');
  });

  it('stops with the reason of the signal, sends nothing more and releases the fault', async () => {
    const controller = new AbortController();
    const reason = new Error('the test timed out');
    const faults = fake({ on: () => ({ effect: 'applied' }) });
    let sent = 0;
    const save = async () => {
      sent += 1;
      if (sent === 10) controller.abort(reason);
      return answer(200);
    };
    const check = concurrency({
      cases: one,
      given,
      run: { a: save, b: save },
      read: () => 1,
      faults: faults.fault,
      signal: controller.signal,
    });
    await expect(check).rejects.toBe(reason);
    await pause(50);
    expect(sent).toBe(10);
    expect(faults.released).toBe(5);
  });

  it('passes an application whose answers take a different time each call', async () => {
    const team = teams('atomic');
    const check = concurrency({
      cases: one,
      given: team.given,
      run: {
        ana: async ({ data }) => (await pause(Math.random() * 20), team.leave(data, 'ana')),
        leo: async ({ data }) => (await pause(Math.random() * 20), team.leave(data, 'leo')),
      },
      read: ({ data, id }) => ({ [id]: team.left(data).length }),
      attempts: 20,
    });
    await expect(check).resolves.toMatchObject({ verdict: 'passed' });
  });
});
