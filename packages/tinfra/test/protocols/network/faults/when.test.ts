import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { FaultRequest } from '../../../../src/protocols/network';
import { bank } from './bank';

const keyed = (key: string) => (request: FaultRequest) =>
  request.headers['idempotency-key'] === key;

describe('when', () => {
  it('breaks only the request it selects, also on a route used before', async () => {
    const { faults, post } = await bank();
    const first = faults.loseReply({ when: keyed('a') }).once();
    await expect(first.during(() => post('a'))).resolves.toBe('lost');
    const second = faults.loseReply({ when: keyed('b') }).once();
    await expect(second.during(() => Promise.all([post('a'), post('b')]))).resolves.toEqual([
      201,
      'lost',
    ]);
  });

  it('reads the body of the typed operation, which arrives whole', async () => {
    const { faults, charges, post } = await bank();
    const body = JSON.stringify({ total: 7 });
    const chosen = faults
      .unreachable({
        operation: {
          method: 'post',
          path: '/charges',
          input: { body: z.object({ total: z.number() }) },
        },
        when: (request) => request.body.total === 7,
      })
      .once();
    await expect(chosen.during(() => post('a', '/charges', body))).resolves.toBe('lost');
    const passing = faults.unreachable({ when: (request) => request.body === 'nothing' }).once();
    const large = 'y'.repeat(900_000);
    await expect(passing.during(async () => [await post('b', '/charges', large)])).rejects.toThrow(
      'did not act',
    );
    expect(charges.map((charge) => charge.body.length)).toEqual([900_000]);
  });

  it.each(['unreachable', 'loseReply'] as const)(
    'forwards a body too large to read whole and covers nothing: %s',
    async (kind) => {
      const { faults, charges, post } = await bank();
      const large = 'z'.repeat(3_000_000);
      const chosen = faults[kind]({
        when: (request) => {
          try {
            return request.body !== undefined;
          } catch {
            return true;
          }
        },
      }).once();
      let status: unknown;
      const run = async () => (status = await post('a', '/charges', large));
      await expect(chosen.during(run)).rejects.toThrow('larger than 1 MiB');
      expect(status).toBe(201);
      expect(charges[0]?.body.length).toBe(large.length);
    },
  );

  it('covers nothing when it throws', async () => {
    const { faults, post } = await bank();
    const chosen = faults
      .unreachable({
        when: () => {
          throw new Error('broken');
        },
      })
      .once();
    await expect(chosen.during(() => post('a'))).rejects.toThrow('`when` threw');
  });
});
