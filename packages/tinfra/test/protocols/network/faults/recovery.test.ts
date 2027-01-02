import { describe, expect, it } from 'vitest';
import { check } from '../../../../src/protocols/checks/public';
import type { Attempt } from '../../../../src/protocols/checks/public';
import { grpc } from '../../../../src/protocols/clients/rpc';
import { httpFaults } from '../../../../src/protocols/network';
import { fake, failure } from '../../checks/fakes';
import { get, serve } from '../../clients/rpc/status/server';
import { bank } from './bank';

/**
 * An application in front of a real bank, which answers `lost` when the reply of the bank is lost
 * and `resent` when the client sends the same intent again.
 */
async function shop({ lost = 502, resent = 201, times = 'once' as 'once' | 'always' }) {
  const made = await bank();
  const seen = new Set<string>();
  const rule = httpFaults(made.net).loseReply({
    method: 'POST',
    path: '/once',
    when: (request, { id }) => request.headers['idempotency-key'] === id,
  });
  return {
    faults: rule[times](),
    run: async ({ id }: { readonly id: string }) => {
      const again = seen.has(id);
      seen.add(id);
      if (again && resent !== 201) return new Response(null, { status: resent });
      const got = await made.post(id, '/once');
      return new Response(null, { status: got === 201 ? 201 : lost });
    },
    read: ({ id }: { readonly id: string }) =>
      made.charges.filter((charge) => charge.key === id).length,
    verify: ({ state }: { readonly state: number }) => state === 1,
  };
}

const retryOnce = (attempt: Attempt<Response, number>) =>
  attempt.kind === 'response' && attempt.result.status === 502;

const violations = async (ran: Promise<unknown>) => {
  const { report } = await failure(ran);
  return report.verdict === 'failed' ? report.violations : [];
};

const notRecovered = (answer: string): unknown[] => [
  expect.objectContaining({ stage: 'run', evidence: 'not_recovered', answer }),
];

/** The same shop, with a run that returns a value of its own instead of a response. */
async function ownValue(holds: boolean) {
  const app = await shop({});
  const run = async (context: { readonly id: string }) => {
    const { status } = await app.run(context);
    return { status };
  };
  return check.resilience({ ...app, run, retryOnce: () => true, verify: () => holds });
}

describe('check.resilience with `retryOnce`, against a real bank', () => {
  it.each([409, 401])('fails when the client ends with a %i', async (resent) => {
    const got = await violations(check.resilience({ ...(await shop({ resent })), retryOnce }));
    expect(got).toEqual(notRecovered(`got ${resent}`));
  });

  it.each([500, 503])('reports a final %i once, as the failure that it is', async (resent) => {
    const got = await violations(check.resilience({ ...(await shop({ resent })), retryOnce }));
    expect(got).toEqual([expect.objectContaining({ answer: `got ${resent}` })]);
    expect(got[0]).not.toHaveProperty('evidence', 'not_recovered');
  });

  it('passes when the resend is accepted', async () => {
    const report = await check.resilience({ ...(await shop({})), retryOnce });
    expect(report.excused).toHaveLength(1);
  });

  it('passes an excused 502 without `retryOnce`', async () => {
    const report = await check.resilience(await shop({}));
    expect(report.excused).toHaveLength(1);
  });

  it('fails when the application stops answering what `retryOnce` waits for', async () => {
    const got = await violations(check.resilience({ ...(await shop({ lost: 503 })), retryOnce }));
    expect(got).toEqual(notRecovered('got 503'));
  });

  it('fails when an `always` fault explains the last 502', async () => {
    const got = await violations(
      check.resilience({ ...(await shop({ times: 'always' })), retryOnce }),
    );
    expect(got).toEqual(notRecovered('got 502'));
  });

  it('leaves a value of the author to `verify`', async () => {
    await ownValue(true);
    expect(await violations(ownValue(false))).toEqual([
      expect.objectContaining({ stage: 'verify' }),
    ]);
  });
});

describe('check.resilience with `retryOnce`, against a real gRPC server', () => {
  const UNAVAILABLE = 14;

  /** The control is accepted, the faulted call is `UNAVAILABLE` and the resend gets `then`. */
  async function replayed(then: 'echo' | 'not-found', effect: 'failed' | 'applied' = 'failed') {
    const server = await serve();
    await using client = grpc.client({ baseUrl: server.address, security: { kind: 'insecure' } });
    const commands = ['echo', 'unavailable', then];
    try {
      return await check.resilience({
        faults: fake({ on: () => ({ effect }) }).fault,
        run: () => client.bind(get).result({ command: commands.shift() ?? 'echo' }),
        read: () => 1,
        retryOnce: (attempt) =>
          attempt.kind === 'response' && attempt.result.status.code === UNAVAILABLE,
        verify: () => true,
      });
    } finally {
      await server.close();
    }
  }

  it('passes when the resend is accepted', async () => {
    const report = await replayed('echo');
    expect(report.excused).toHaveLength(1);
  });

  it('fails when the resend is refused', async () => {
    expect(await violations(replayed('not-found'))).toEqual(notRecovered('got gRPC NOT_FOUND'));
  });

  it('does not clear an `UNAVAILABLE` that no fault explains', async () => {
    const got = await violations(replayed('echo', 'applied'));
    expect(got).toEqual([expect.objectContaining({ answer: 'got gRPC UNAVAILABLE' })]);
  });
});
