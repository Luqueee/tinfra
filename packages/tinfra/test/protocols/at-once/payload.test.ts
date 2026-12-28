import { expect, it } from 'vitest';
import { atOnce } from '../../../src/protocols/at-once';
import { failure, pause } from './apps';

it('shows no header, address, query, body or id of an attempt', async () => {
  const ids: string[] = [];
  const responses: Response[] = [];
  let inFlight = 0;
  const pay = async (paid: string[], id: string) => {
    const request = new Request('http://bank.test/pay?card=4111', {
      method: 'POST',
      headers: { authorization: 'Bearer s3cret' },
      body: 'pin=9876',
    });
    const crowded = inFlight++ > 0;
    await pause();
    inFlight--;
    paid.push(`${id} pays ${(await request.text()).length}`);
    // The loser already paid when it says that it could not, so its retry pays twice.
    if (crowded) throw new Error(`no room for ${id}`);
    const response = new Response('receipt-body', { headers: { 'x-receipt': 'r3ceipt' } });
    responses.push(response);
    return response;
  };
  const error = await failure(
    atOnce({
      given: (id) => {
        ids.push(id);
        return [] as string[];
      },
      run: {
        'ana pays': (id, paid) => pay(paid, id),
        'leo pays': (id, paid) => pay(paid, id),
      },
      read: (id, paid) => ({ [`by ${id}`]: paid.length, last: paid.at(-1) }),
    }),
  );
  expect(error.code).toBe('neither_order');
  expect(error.message).toContain('ana pays');
  expect(error.message).toContain('got 200');
  expect(error.message).toContain('threw: no room for ‹id›');
  expect(error.message).toContain('by ‹id›: expected 2, got 3');
  for (const hidden of ['s3cret', 'bank.test', '4111', '9876', 'receipt-body', 'r3ceipt', ...ids])
    expect(error.message).not.toContain(hidden);
  expect(responses.every((response) => response.bodyUsed)).toBe(true);
});
