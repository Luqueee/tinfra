import { setTimeout as pause } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { concurrency } from '../../../../src/protocols/checks';
import type { CheckContext, Fault } from '../../../../src/protocols/checks';
import type { FaultRequest } from '../../../../src/protocols/network';
import { bank } from '../../network/faults/bank';
import { answer } from '../fakes';
import { rejection } from './team';

const mine = (request: FaultRequest, { id }: CheckContext) =>
  request.headers['idempotency-key'] === id;

type Bank = Awaited<ReturnType<typeof bank>>;

/** Buys twice with one key, and answers 502 when none of its `tries` calls was answered. */
function shop(made: Bank, path: '/once' | '/charges', faults: Fault, tries = 3) {
  const paid = (id: string) => made.charges.filter((charge) => charge.key === id).length;
  const pay = async ({ id }: CheckContext) => {
    // On `/charges` it is the shop that looks before it charges.
    if (path === '/charges' && paid(id) > 0) return answer(200);
    // Longer than any start delay of a pair: both look before either charges, and both are open.
    await pause(150);
    for (let tried = 0; tried < tries; tried += 1) {
      if ((await made.post(id, path)) === 201) return answer(200);
    }
    return answer(502);
  };
  return concurrency({
    cases: { example: undefined },
    given: () => 0,
    run: { first: pay, second: pay },
    read: ({ id }) => paid(id),
    faults,
    attempts: 4,
  });
}

describe('check.concurrency with the faults of a network', { timeout: 20_000 }, () => {
  it('finds the second charge under a delay, and passes the bank that refuses it', async () => {
    const made = await bank();
    const slow = made.faults.latency({ delayMs: 60, when: mine }).always();
    const error = await rejection(shop(made, '/charges', slow));
    expect(error.report).toMatchObject({
      verdict: 'failed',
      violations: [{ evidence: 'neither_order', attempt: 1 }],
    });
    await expect(shop(made, '/once', slow)).resolves.toMatchObject({ verdict: 'passed' });
  });

  it('fails on the 502 that a lost reply makes an operation answer, and names the fault', async () => {
    const made = await bank();
    const lost = made.faults.loseReply({ when: mine }).once();
    const error = await rejection(shop(made, '/once', lost, 1));
    expect(error.report).toMatchObject({
      verdict: 'failed',
      violations: [{ evidence: 'operation_crashed', operation: 'first', answer: 'got 502' }],
    });
    expect(error.message).toContain('(after ');
  });

  it('is incomplete, not a race, when a single lost reply cannot be told apart', async () => {
    const made = await bank();
    const lost = made.faults.loseReply({ when: mine }).once();
    const error = await rejection(shop(made, '/once', lost));
    expect(error.report).toMatchObject({ verdict: 'incomplete' });
  });
});
