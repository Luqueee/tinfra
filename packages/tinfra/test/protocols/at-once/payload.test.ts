import { expect, it } from 'vitest';
import { atOnce } from '../../../src/protocols/at-once';
import { counter, failure, pause } from './apps';

/** An answer and errors that carry what a message must not show. */
const secret = () =>
  new Response('receipt-body', { status: 500, headers: { 'x-receipt': 'r3ceipt' } });

it.each([
  ['a returned status', secret, 'got 500'],
  [
    'a thrown error with a response',
    () => {
      const message = 'POST http://bank.test/pay?card=4111 with Bearer s3cret and pin=9876';
      throw Object.assign(new Error(message), { response: secret() });
    },
    'got 500',
  ],
  [
    'no answer',
    (id: string) => {
      throw new TypeError(`no answer for ${id}`);
    },
    'threw: no answer for ‹id›',
  ],
])('shows no secret or id in a crash by %s', async (_name, crash, said) => {
  const ids: string[] = [];
  const crashing = (refusal: Parameters<typeof counter>[0]) => {
    const app = counter(refusal);
    return {
      ...app,
      given: (id: string) => {
        ids.push(id);
        return app.given(id);
      },
    };
  };
  const atOnceOnly = crashing((attempt, id) =>
    attempt > 0 ? crash(id) : new Response(null, { status: 409 }),
  );
  const together = await failure(atOnce({ ...atOnceOnly, tries: 2 }));
  expect(together.message).toContain(`change source: ${said}, in 2 of 2 attempts`);
  const alone = await failure(atOnce(crashing((_, id) => crash(id))));
  expect(alone.message).toContain(`It ${said}.`);
  for (const { code, message } of [together, alone]) {
    expect(code).toBe('operation_crashed');
    for (const hidden of ['s3cret', 'bank.test', '4111', '9876', 'receipt-body', 'r3ceipt', ...ids])
      expect(message).not.toContain(hidden);
  }
});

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
