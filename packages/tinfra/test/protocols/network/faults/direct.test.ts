import { describe, expect, it } from 'vitest';
import { CheckError, resilience } from '../../../../src/protocols/checks';
import type { CheckReport } from '../../../../src/protocols/checks';
import { createOperationClient } from '../../../../src/protocols/clients/http/client';
import { z } from 'zod';
import type { FaultRequest } from '../../../../src/protocols/network';
import { upstream } from '../proxy/peers';
import { bank } from './bank';

const charge = {
  method: 'POST',
  path: '/once',
  input: { headers: z.object({ 'idempotency-key': z.string() }) },
  responses: { 201: z.object({}).optional() },
} as const;
const contract = { once: charge, twice: { ...charge, path: '/charges' } } as const;

const mine = (request: FaultRequest, { id }: { readonly id: string }) =>
  request.headers['idempotency-key'] === id;

const verdict = (check: Promise<CheckReport>) =>
  check.catch((error: unknown) => {
    if (error instanceof CheckError) return error.report;
    throw error;
  });

/** A test that calls the service itself, and sends once more when it got no answer. */
async function direct() {
  const made = await bank();
  const api = createOperationClient({ baseUrl: made.url, contract });
  const scenario = {
    cases: { example: 1 },
    given: () => 1,
    read: ({ id }: { id: string }) => made.charges.filter((one) => one.key === id).length,
    retryOnce: () => true,
    verify: ({ state }: { state: number }) => {
      expect(state).toBe(1);
    },
    faults: made.faults.loseReply({ when: mine }).once(),
  };
  const pay = (path: 'once' | 'twice', id: string) =>
    api[path].result({ headers: { 'idempotency-key': id } });
  return { ...made, scenario, pay };
}

describe('a lost reply on a service the test calls itself', () => {
  it('passes a service that charges once however often it is asked', async () => {
    const { scenario, pay } = await direct();
    const check = resilience({ ...scenario, run: ({ id }) => pay('once', id) });
    await expect(verdict(check)).resolves.toMatchObject({ verdict: 'passed', injections: 1 });
  });

  it('passes a service that the first call never reached', async () => {
    const { scenario, pay, faults } = await direct();
    const lost = faults.unreachable({ when: mine }).once();
    const check = resilience({ ...scenario, faults: lost, run: ({ id }) => pay('twice', id) });
    await expect(verdict(check)).resolves.toMatchObject({ verdict: 'passed', injections: 1 });
  });

  it('keeps the address of its own cut out of JSON', async () => {
    const { pay, faults } = await direct();
    const lost = faults.loseReply({}).once();
    const error: unknown = await lost.during(() =>
      pay('once', 'a').catch((thrown: unknown) => thrown),
    );
    expect(error).toHaveProperty('~origin');
    expect(JSON.stringify(error)).not.toContain('origin');
  });

  it('fails a service that charges again', async () => {
    const { scenario, pay } = await direct();
    const report = await verdict(resilience({ ...scenario, run: ({ id }) => pay('twice', id) }));
    expect(report).toMatchObject({ verdict: 'failed', injections: 1 });
    expect(JSON.stringify(report)).toContain('verify');
    expect(JSON.stringify(report)).not.toContain('127.0.0.1');
  });

  it('fails an application that closes its own connection to the test', async () => {
    const { scenario, post } = await direct();
    // The application calls the service, and drops the caller when that fails.
    const { url: closing } = await upstream((request, response) => {
      const id = String(request.headers['idempotency-key']);
      void post(id, '/once').then((status) => {
        if (status === 'lost') response.destroy();
        else response.writeHead(201, { 'content-type': 'application/json' }).end('{}');
      });
    });
    const api = createOperationClient({ baseUrl: closing, contract });
    const run = ({ id }: { id: string }) => api.once.result({ headers: { 'idempotency-key': id } });
    const report = await verdict(resilience({ ...scenario, run }));
    expect(report).toMatchObject({ verdict: 'failed', injections: 1 });
    expect(report).toMatchObject({
      violations: [{ stage: 'run', answer: 'transport connection_lost' }],
      excused: [],
    });
  });
});

function signalled() {
  const done = new AbortController();
  const promise = new Promise<void>((resolve) =>
    done.signal.addEventListener('abort', () => resolve()),
  );
  return { promise, resolve: () => done.abort() };
}

/** Two submissions that lose a connection to the network, of which `callers` call it. */
const lose = async (callers: number) => {
  const { faults, url } = await direct();
  const api = createOperationClient({ baseUrl: url, contract });
  const signal = new AbortController().signal;
  const armed = await faults
    .loseReply({})
    .once()
    .arm({ id: 'one', signal, admit: () => true });
  const gate = signalled();
  const paid = signalled();
  const pay = () =>
    api.once.result({ headers: { 'idempotency-key': 'one' } }).finally(paid.resolve);
  const submissions = [0, 1].map((submission) =>
    armed.submit(submission, async () => {
      await gate.promise;
      if (submission < callers) return pay();
      // Another connection to the same address, lost for a reason of its own.
      await paid.promise;
      throw Object.assign(new Error('lost'), {
        code: 'connection_lost',
        '~origin': new URL(url).origin,
      });
    }),
  );
  gate.resolve();
  await Promise.allSettled(submissions);
  await armed.release();
  return armed.report();
};

describe('which submission a cut reached', () => {
  it('is the only one that lost its connection to the network', async () => {
    const { injections, uncovered } = await lose(1 + 1);
    expect(uncovered).toBeUndefined();
    expect(injections).toMatchObject([{ effect: 'cut' }]);
  });

  it('is nobody when two lost one and one was cut: incomplete', async () => {
    const { injections, uncovered } = await lose(1);
    expect(uncovered).toContain('cannot be told which submission');
    expect(injections).toMatchObject([{ effect: 'failed', submission: 'unproven' }]);
  });
});
