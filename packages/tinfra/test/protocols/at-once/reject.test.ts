import { describe, expect, it } from 'vitest';
import { http } from 'tinfra';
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

  it.each([
    ['updatedAt', () => ({ members: 1, updatedAt: Math.floor(Date.now() / 1000) })],
    [
      'users.0.token',
      (() => {
        let next = 0;
        return () => ({ users: [{ token: next++ }] });
      })(),
    ],
  ])('names `%s` when the runs of an order differ there', async (path, read) => {
    const { count, scenario } = counted({ ...nothing, read });
    const error = await failure(atOnce(scenario));
    expect(error.code).toBe('scenario_failed');
    expect(error.message).toContain(`\`first\` then \`second\` differ at \`${path}\``);
    expect(error.message).toContain('Leave it out of `read`');
    expect(count.started).toBe(8);
  });

  it('names every place that differs, to leave them out in one go', async () => {
    let next = 0;
    const read = () => ({ id: next++, name: 'ana', at: next });
    const error = await failure(atOnce({ ...nothing, read }));
    expect(error.message).toContain('differ at `id`, `at` of what `read` returns');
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

  it.each(['result', 'raw'] as const)('sees a refusal in `client.%s`', async (method) => {
    const client = http.client({
      baseUrl: 'http://team.test',
      contract: http.define({
        leave: { method: 'POST', path: '/leave', responses: { 401: undefined } },
      }),
      fetch: async () => new Response(null, { status: 401 }),
    });
    const leave = () => client[method]('leave');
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
