import { describe, expect, it } from 'vitest';
import { CheckError, idempotency, resilience } from '../../../../src/protocols/checks';
import type { CheckReport } from '../../../../src/protocols/checks';
import { httpFaults } from '../../../../src/protocols/network';
import type { FaultRequest, HttpFaultSeen } from '../../../../src/protocols/network';
import { bank } from './bank';

const mine = (request: FaultRequest, { id }: { readonly id: string }) =>
  request.headers['idempotency-key'] === id;

/** A shop that charges through the network; `tries` is how often it calls without an answer. */
async function shop(path: '/once' | '/charges', tries = 3) {
  const made = await bank();
  const pay = async (id: string) => {
    let status: unknown;
    for (let tried = 0; status !== 201 && tried < tries; tried += 1) {
      status = await made.post(id, path);
    }
    return new Response(null, { status: status === 201 ? 201 : 502 });
  };
  const scenario = {
    cases: { example: 1 },
    given: () => 1,
    run: ({ id }: { id: string }) => pay(id),
    read: ({ id }: { id: string }) => made.charges.filter((charge) => charge.key === id).length,
    verify: ({ state }: { state: number }) => {
      expect(state).toBeLessThanOrEqual(1);
    },
  };
  return { ...made, scenario };
}

const verdict = (check: Promise<CheckReport>) =>
  check.catch((error: unknown) => {
    if (error instanceof CheckError) return error.report;
    throw error;
  });

describe('checks with the faults of a network', () => {
  it('breaks every discovered call in every way', async () => {
    const { net, scenario } = await shop('/once');
    const catalog = resilience({ ...scenario, faults: httpFaults(net, { when: mine }) });
    await expect(verdict(catalog)).resolves.toMatchObject({ verdict: 'passed', injections: 3 });
  });

  it('finds the second charge after a lost reply', async () => {
    const { faults, scenario } = await shop('/charges');
    const lost = faults.loseReply({ when: mine }).once();
    const report = await verdict(resilience({ ...scenario, faults: lost }));
    expect(report).toMatchObject({ verdict: 'failed', injections: 1 });
  });

  it('is incomplete when no call can be told apart on a route used before', async () => {
    const { faults, scenario, charges } = await shop('/once');
    const lost = faults.loseReply({}).once();
    const report = await verdict(resilience({ ...scenario, faults: lost }));
    expect(report).toMatchObject({ verdict: 'incomplete', injections: 0 });
    expect(charges).toHaveLength(2);
  });

  it('is incomplete when a failure cannot be attributed to one of two submissions', async () => {
    const { faults, scenario } = await shop('/once', 1);
    const lost = faults.loseReply({ when: mine }).once();
    const report = await verdict(idempotency({ ...scenario, faults: lost }));
    expect(report.verdict).toBe('incomplete');
    expect(report.scenarios.map(({ name, result }) => `${name} ${result}`)).toEqual([
      'example: single passed',
      'example: sequential passed',
      'example: concurrent unproven',
    ]);
  });

  it('excuses the failure of an application whose call was still delayed when it gave up', async () => {
    const { faults, scenario, url, charges } = await shop('/once');
    const run = async ({ id }: { id: string }) => {
      const signal = AbortSignal.timeout(100);
      const init = { method: 'POST', headers: { 'idempotency-key': id }, signal };
      return fetch(`${url}/once`, init).then(
        () => new Response(null, { status: 201 }),
        () => new Response(null, { status: 504 }),
      );
    };
    const slow = faults.latency({ delayMs: 400, when: mine }).once();
    const report = await verdict(resilience({ ...scenario, run, faults: slow }));
    expect(report).toMatchObject({ verdict: 'passed', injections: 1 });
    expect(report.excused).toHaveLength(1);
    expect(charges).toHaveLength(1);
  });

  it('tells `verify` how many calls matched, and what the service answered', async () => {
    const { faults, scenario, post } = await shop('/once');
    const seen: unknown[] = [];
    const run = async ({ id }: { id: string }) => {
      await Promise.all([post(id, '/once'), post(id, '/once')]);
      return new Response(null, { status: 201 });
    };
    const lost = faults.loseReply({ status: 201, when: mine }).once();
    const verify = ({ fault }: { fault?: HttpFaultSeen }) => {
      seen.push(fault);
    };
    await resilience({ ...scenario, run, verify, faults: lost });
    expect(seen[1]).toMatchObject({ upstreamStatus: 201, matches: 2, path: '/once' });
  });

  it('applies no injection past the budget', async () => {
    const { net, scenario } = await shop('/once');
    const budget = { maxInjections: 1 };
    const faults = httpFaults(net, { when: mine });
    const report = await verdict(resilience({ ...scenario, budget, faults }));
    expect(report).toMatchObject({ verdict: 'incomplete', injections: 1 });
  });
});
