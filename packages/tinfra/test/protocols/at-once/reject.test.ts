import { describe, expect, it } from 'vitest';
import { http } from 'tinfra/protocols';
import { atOnce } from '../../../src/protocols/at-once';
import { counted, failure } from './apps';
import type { Creating } from './apps';

const nothing: Creating<undefined> = {
  given: () => undefined,
  run: { first: () => {}, second: () => {} },
  read: () => 0,
};

/** Throws `boom` from the given call on; learning makes four of each. */
const from = (call: number, boom: Error) => {
  let calls = 0;
  return () => {
    if (++calls >= call) throw boom;
    return undefined;
  };
};

describe.concurrent('atOnce', () => {
  it.each([
    ['one operation', { run: { first: () => {} } }],
    ['three operations', { run: { a: () => {}, b: () => {}, c: () => {} } }],
    ['no tries', { tries: 0 }],
    ['a part of a try', { tries: 1.5 }],
  ])('rejects %s before calling `given`', async (_, wrong) => {
    const { count, scenario } = counted({ ...nothing, ...wrong });
    const error = await failure(atOnce(scenario));
    expect(error.code).toBe('scenario_failed');
    expect(count).toEqual({ given: 0, started: 0, read: 0 });
  });

  it('rejects a `read` that returns a `Response`, because any two would be equal', async () => {
    const error = await failure(atOnce({ ...nothing, read: () => new Response('left') }));
    expect(error.code).toBe('scenario_failed');
    expect(error.message).toContain('return its body');
  });

  it('names an operation that is refused in both orders, and its status', async () => {
    const answer = new Response(null, { status: 401 });
    const { count, scenario } = counted({
      ...nothing,
      run: { 'first leaves': () => answer.clone(), 'second leaves': () => {} },
    });
    const error = await failure(atOnce(scenario));
    expect(error.code).toBe('scenario_failed');
    expect(error.message).toContain('`first leaves` is refused in both orders');
    expect(error.message).toContain('got 401');
    expect(error.message).not.toContain('who are you?');
    expect(count.started).toBe(8);
  });

  it.each(['result', 'exchange'] as const)('sees a refusal in `client.%s`', async (method) => {
    const client = http.client({
      baseUrl: 'http://team.test',
      contract: http.define({
        leave: { method: 'POST', path: '/leave', responses: { 401: undefined } },
      }),
      fetch: async () => new Response(null, { status: 401 }),
    });
    const leave = () => client.leave[method]();
    const error = await failure(atOnce({ ...nothing, run: { first: leave, second: leave } }));
    expect(error.code).toBe('scenario_failed');
    expect(error.message).toContain('`first` is refused in both orders');
    expect(error.message).toContain('got 401');
  });

  it('keeps the error of an operation that always throws', async () => {
    const boom = new Error('not allowed');
    const run = { first: from(1, boom), second: () => {} };
    const error = await failure(atOnce({ ...nothing, run }));
    expect(error.message).toContain('threw: not allowed');
    expect(error.cause).toBe(boom);
  });

  it('keeps the words of an error whose response is `ok`', async () => {
    const boom = Object.assign(new Error('not valid JSON'), { response: new Response('<html>') });
    const run = { first: from(1, boom), second: () => {} };
    const error = await failure(atOnce({ ...nothing, run }));
    expect(error.message).toContain('threw: not valid JSON');
  });

  it.each([
    ['given', 1],
    ['read', 1],
    ['given', 5],
  ])('cannot judge when `%s` throws at call %i', async (name, call) => {
    const boom = new Error(`no database`);
    const error = await failure(atOnce({ ...nothing, [name]: from(call, boom) }));
    expect(error.code).toBe('scenario_failed');
    expect(error.message).toContain(`\`${name}\` threw`);
    expect(error.message).toContain('no database');
    expect(error.cause).toBe(boom);
  });

  it('breaks an attempt whose `read` throws', async () => {
    const boom = new Error('the list is corrupt');
    const { count, scenario } = counted({ ...nothing, read: from(5, boom) });
    const error = await failure(atOnce(scenario));
    expect(error.code).toBe('neither_order');
    expect(error.message).toContain('attempt 1 of 100');
    expect(error.message).toContain('`read` threw: the list is corrupt');
    expect(error.cause).toBe(boom);
    expect(count.given).toBe(5);
  });
});

describe.concurrent('atOnce when two runs of an order differ', () => {
  it.each([
    ['updatedAt', () => ({ members: 1, updatedAt: Math.floor(Date.now() / 1000) })],
    [
      'users.0.token',
      (() => {
        let next = 0;
        return () => ({ users: [{ token: next++ }] });
      })(),
    ],
  ])('shows both values of `%s` when the runs of an order differ there', async (path, read) => {
    const { count, scenario } = counted({ ...nothing, read });
    const error = await failure(atOnce(scenario));
    expect(error.code).toBe('scenario_failed');
    expect(error.message).toContain('runs of `first` then `second` differ');
    const values = new RegExp(`\n  ${path}: (\\d+) in one, (\\d+) in the other\n`);
    const [, one, other] = values.exec(error.message) ?? [];
    expect(Number(other)).toBeGreaterThan(Number(one));
    expect(error.message).toContain('check what `given` creates');
    expect(count.started).toBe(8);
  });

  it('shows ten of the places that differ and counts the rest', async () => {
    let next = 0;
    const read = () => Array.from({ length: 12 }, () => next++);
    const error = await failure(atOnce({ ...nothing, read }));
    expect(error.message.match(/ in one, /g)).toHaveLength(10);
    expect(error.message).toContain('\n  … and 2 more\n');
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
    const error = await failure(atOnce({ ...nothing, read }));
    expect(error.message).toContain('‹id›');
    expect(error.message).not.toMatch(/t[0-9a-f]{12}/);
  });
});
