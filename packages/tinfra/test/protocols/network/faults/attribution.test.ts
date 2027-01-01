import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CheckError, idempotency, resilience } from '../../../../src/protocols/checks';
import type { CheckReport } from '../../../../src/protocols/checks';
import { createOperationClient } from '../../../../src/protocols/clients/http/client';
import { httpFaults, network } from '../../../../src/protocols/network';
import { open } from '../../../../src/runtime/environment';
import { upstream } from '../proxy/peers';

/** A service behind a network, which drops or holds a reply as the headers of the call say. */
async function behind() {
  const held: (() => void)[] = [];
  const { url: address } = await upstream((request: IncomingMessage, response) => {
    request.resume();
    const answer = () => {
      response.writeHead(201, { 'content-type': 'application/json' });
      response.end('{}');
    };
    if (request.headers['x-drop']) request.socket.destroy();
    else if (request.headers['x-hold']) held.push(answer);
    else answer();
  });
  const net = await open(network({ services: { bank: address } }));
  return { net, url: net.url.bank, faults: httpFaults(net), held };
}

const verdict = (check: Promise<CheckReport>) =>
  check.catch((error: unknown) => {
    if (error instanceof CheckError) return error.report;
    throw error;
  });

const charge = {
  method: 'POST',
  path: '/charges',
  input: { headers: z.object({ 'x-drop': z.string().optional() }) },
  responses: { 201: z.object({}) },
} as const;
const contract = { charge, notify: { ...charge, path: '/notices' } } as const;

describe('which submission a fault reached', () => {
  it('excuses no later submission for a call made by one that already answered', async () => {
    const { net, url, faults, held } = await behind();
    await using _ = net;
    let runs = 0;
    let early: Promise<unknown> = Promise.resolve();
    const post = (hold: boolean) =>
      fetch(`${url}/charges`, { method: 'POST', headers: hold ? { 'x-hold': '1' } : {} }).then(
        (response) => response.arrayBuffer(),
        () => 'lost',
      );
    const check = idempotency({
      cases: { one: 1 },
      given: () => 1,
      // The second run leaves its call behind; the third sees it lose its reply and has a bug.
      run: async () => {
        runs += 1;
        if (runs === 2) {
          early = post(true);
          await expect.poll(() => held.length).toBe(1);
          return new Response(null, { status: 201 });
        }
        if (runs === 3) {
          held[0]?.();
          await early;
          return new Response(null, { status: 502 });
        }
        await post(false);
        return new Response(null, { status: 201 });
      },
      read: () => 1,
      verify: () => true,
      faults: faults.loseReply({ when: () => true }).once(),
    });
    await expect(verdict(check)).resolves.toMatchObject({
      verdict: 'failed',
      violations: expect.arrayContaining([
        expect.objectContaining({ scenario: 'one: sequential', answer: 'got 502' }),
      ]) as unknown,
    });
  });

  it('proves nothing when the service dropped another call at the same address', async () => {
    const { net, url, faults } = await behind();
    await using _ = net;
    const api = createOperationClient({ baseUrl: url, contract });
    const check = resilience({
      cases: { one: 1 },
      given: () => 1,
      // It handles the lost charge, and then the service drops its notice: a bug of the service.
      run: async () => {
        let lost = false;
        await api.charge.result({ headers: {} }).catch(() => (lost = true));
        return api.notify.result({ headers: lost ? { 'x-drop': '1' } : {} });
      },
      read: () => 1,
      retryOnce: () => true,
      verify: () => true,
      faults: faults.loseReply({ operation: contract.charge, when: () => true }).once(),
    });
    await expect(verdict(check)).resolves.toMatchObject({ verdict: 'incomplete' });
  });
});
