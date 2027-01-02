// Real time on purpose: the engine waits between two runs of an order.
import { createServer } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { describe, expect, it, onTestFinished } from 'vitest';
import { concurrency } from '../../../../src/protocols/checks';
import { answer } from '../fakes';
import { rejection } from './team';

const ok = () => answer(200);
const reason = new Error('the test timed out');

/** Throws `boom` from the given call on; learning makes four of each. */
const from = (call: number, boom: Error) => {
  let calls = 0;
  return () => {
    if (++calls >= call) throw boom;
    return 0;
  };
};

/** Answers before its work ends. */
const later = ({ data }: { readonly data: { work: Promise<number>; done: number } }) => {
  data.work = Promise.all([data.work, pause(20)]).then(() => (data.done += 1));
  return answer(202);
};

/** Writes the whole page back, so it loses what was written while it worked. */
const edit = async ({ data }: { readonly data: Record<string, string> }, field: string) => {
  const copy = { ...data };
  await pause(40);
  Object.assign(data, { ...copy, [field]: 'new' });
  return answer(200);
};

describe('check.concurrency, what a verdict shows', () => {
  it('allows both outcomes when one order refuses the second operation', async () => {
    const check = concurrency({
      given: () => ({ project: true, tasks: 0 }),
      run: {
        drop: ({ data }) => {
          Object.assign(data, { project: false, tasks: 0 });
          return answer(200);
        },
        add: ({ data }) => {
          if (!data.project) return answer(404);
          data.tasks += 1;
          return answer(200);
        },
      },
      read: ({ data }) => ({ ...data }),
      attempts: 3,
    });
    await expect(check).resolves.toMatchObject({ verdict: 'passed' });
  });

  it('compares values that are not JSON, without the id of the attempt', async () => {
    const check = concurrency({
      run: { a: ok, b: ok },
      read: ({ id }) => ({
        [id]: [{ id }],
        at: new Date(0),
        tags: new Set(['a']),
        owners: new Map([['ana', 1]]),
      }),
      attempts: 2,
    });
    await expect(check).resolves.toMatchObject({ verdict: 'passed' });
  });

  it('leaves it to `read` to wait for work that ends after the answer', async () => {
    const check = concurrency({
      given: () => ({ work: Promise.resolve(0), done: 0 }),
      run: { a: later, b: later },
      read: async ({ data }) => {
        await data.work;
        return data.done;
      },
      attempts: 2,
    });
    await expect(check).resolves.toMatchObject({ verdict: 'passed' });
  });

  it('stops at the first attempt that loses an edit', async () => {
    let givens = 0;
    const check = concurrency({
      given: (): Record<string, string> => (givens++, { title: 'old', body: 'old' }),
      run: { title: (context) => edit(context, 'title'), body: (context) => edit(context, 'body') },
      read: ({ data }) => ({ ...data }),
    });
    const error = await rejection(check);
    expect(error.report).toMatchObject({ violations: [{ evidence: 'neither_order', attempt: 1 }] });
    expect(givens).toBe(5);
  });
});

describe('check.concurrency, when something breaks', () => {
  it('keeps the error and its words when an operation always throws', async () => {
    const boom = Object.assign(new Error('not valid JSON'), { response: new Response('<html>') });
    const error = await rejection(concurrency({ run: { a: from(1, boom), b: ok }, read: ok }));
    expect(error.message).toContain('not valid JSON');
    expect(error.cause).toBe(boom);
  });

  it.each([
    ['a thrown 500 `Response`', 'got 500', () => answer(500)],
    ['a 500 in the second run of an order', 'got 500', () => answer(500)],
  ])('takes %s for a crash', async (name, label, thrown) => {
    let calls = 0;
    const save = () => {
      calls += 1;
      if (!name.includes('second') || calls === 3) throw thrown();
      return answer(200);
    };
    const error = await rejection(concurrency({ run: { a: save, b: ok }, read: () => 1 }));
    expect(error.report).toMatchObject({
      violations: [{ evidence: 'operation_crashed', answer: label }],
    });
  });

  it('fails when the server closes the connection of a plain `fetch`', async () => {
    const server = createServer((socket) => socket.once('data', () => socket.destroy()));
    await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
    onTestFinished(() => new Promise<void>((closed) => server.close(() => closed())));
    const address = server.address();
    if (typeof address !== 'object' || address === null) throw new Error('the server has no port');
    const send = () => fetch(`http://127.0.0.1:${address.port}/`, { method: 'POST' });
    const error = await rejection(concurrency({ run: { a: send, b: ok }, read: () => 1 }));
    expect(error.report).toMatchObject({
      violations: [{ evidence: 'unclassified', operation: 'a' }],
    });
  });

  it.each([
    ['given', 1, 'scenario_failed'],
    ['given', 5, 'scenario_failed'],
    ['read', 1, 'scenario_failed'],
  ])('cannot judge when `%s` throws at call %i', async (part, call) => {
    const boom = new Error('no database');
    const check = concurrency({
      run: { a: ok, b: ok },
      given: part === 'given' ? from(call, boom) : () => 0,
      read: part === 'read' ? from(call, boom) : () => 0,
    });
    await expect(check).rejects.toThrow('no database');
    await expect(check).rejects.toMatchObject({ code: 'scenario_failed', cause: boom });
  });

  it('fails a pair whose `read` throws', async () => {
    const boom = new Error('the list is corrupt');
    const error = await rejection(concurrency({ run: { a: ok, b: ok }, read: from(5, boom) }));
    expect(error.report).toMatchObject({ violations: [{ stage: 'read', attempt: 1 }] });
    expect(error.cause).toBe(boom);
  });

  it('shows ten of the places where two runs of an order differ', async () => {
    let next = 0;
    const read = () => Array.from({ length: 12 }, () => next++);
    const check = concurrency({ run: { a: ok, b: ok }, read });
    await expect(check).rejects.toThrow('… and 2 more');
  });

  it.each([
    ['a `Map`', (id: string) => new Map([[id, 'ana']])],
    [
      'a class instance',
      (id: string) =>
        new (class Team {
          readonly owner = id;
        })(),
    ],
  ])('keeps the id of the attempt out of the message for %s', async (_, read) => {
    const check = concurrency({ run: { a: ok, b: ok }, read: ({ id }) => read(id) });
    const said = String(await check.catch((error: unknown) => error));
    expect(said).toContain('‹id›');
    expect(said).not.toMatch(/t[0-9a-f]{12}/);
  });

  it('shows no header, body or id of an answer', async () => {
    const ids: string[] = [];
    const crash = ({ id }: { readonly id: string }) => {
      ids.push(id);
      const headers = { 'x-receipt': 'r3ceipt' };
      return new Response('receipt-body', { status: 500, headers });
    };
    const error = await rejection(concurrency({ run: { a: crash, b: ok }, read: () => 1 }));
    for (const hidden of ['receipt-body', 'r3ceipt', ...ids]) {
      expect(error.message).not.toContain(hidden);
    }
  });
});

describe('check.concurrency, cancelled', () => {
  it('does nothing with a signal that already aborted', async () => {
    let givens = 0;
    const check = concurrency({
      given: () => (givens += 1),
      run: { a: ok, b: ok },
      read: () => 1,
      signal: AbortSignal.abort(reason),
    });
    await expect(check).rejects.toBe(reason);
    expect(givens).toBe(0);
  });

  it('stops during the pause between two runs of an order', async () => {
    const controller = new AbortController();
    let reads = 0;
    const check = concurrency({
      run: { a: ok, b: ok },
      read: () => {
        if (++reads === 2) setTimeout(() => controller.abort(reason), 50);
        return 1;
      },
      signal: controller.signal,
    });
    await expect(check).rejects.toBe(reason);
    await pause(1200);
    expect(reads).toBe(2);
  });
});
