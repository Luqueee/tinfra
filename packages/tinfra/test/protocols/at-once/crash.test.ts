import { createServer } from 'node:net';
import { describe, expect, it } from 'vitest';
import { http, HttpStatusError } from 'tinfra/protocols';
import { atOnce } from '../../../src/protocols/at-once';
import { noResponse } from '../checks/fakes';
import { counted, counter, failure, seat } from './apps';
import type { Counter, Creating } from './apps';

const ALLOW = 'If you expect this, set `allowCrashes: true`.';
const HEADER =
  'Sent at once, the application crashed, although each result is what one of the orders leaves:';

const answer = (status: number) => new Response(null, { status });

/** 500 to the source that arrives second when both are sent at once, and 400 otherwise. */
const unlocked = () => counter((attempt) => answer(attempt > 0 ? 500 : 400));

/** Sends what `change source` got through `send`, as a client of the application would. */
function through(
  app: Creating<Counter>,
  send: (answer: Response) => Promise<unknown>,
): Creating<Counter> {
  const change = app.run['change source'];
  if (!change) throw new Error('no `change source`');
  return {
    ...app,
    run: {
      ...app.run,
      'change source': async (id, data) => {
        const got = await change(id, data);
        if (!(got instanceof Response)) throw new Error('`change source` returns a `Response`');
        return send(got);
      },
    },
  };
}

/** Two saves that each fail once, in the attempts given, and work when sent again. */
function flaky(failing: {
  readonly ana: readonly number[];
  readonly leo: readonly number[];
  readonly fail: (name: string) => Response;
}): Creating<{ attempt: number; failed: Set<string> }> {
  let rounds = 0;
  const save = (name: 'ana' | 'leo', data: { attempt: number; failed: Set<string> }) => {
    if (!failing[name].includes(data.attempt) || data.failed.has(name)) return new Response();
    data.failed.add(name);
    return failing.fail(name);
  };
  return {
    given: () => ({ attempt: ++rounds - 4, failed: new Set<string>() }),
    run: {
      'ana saves': (_, data) => save('ana', data),
      'leo saves': (_, data) => save('leo', data),
    },
    read: () => 0,
  };
}

const cut = () =>
  new ReadableStream({ start: (body) => body.error(new Error('the body was cut')) });

it('counts a 500 whose body does not arrive', async () => {
  const app = counter((attempt) =>
    attempt > 0 ? new Response(cut(), { status: 500 }) : answer(409),
  );
  const error = await failure(atOnce({ ...app, tries: 2 }));
  expect(error.message).toContain('change source: got 500, in 2 of 2 attempts');
});

it.each([
  ['a thrown 500 `Response`', 'got 500', () => answer(500)],
  [
    'a marked transport error that is no `TypeError`',
    'no response (connection_lost)',
    () => noResponse('connection_lost'),
  ],
])('does not take %s for a refusal', async (_, said, thrown) => {
  const app = counter((attempt) => {
    if (attempt > 0) throw thrown();
    return answer(409);
  });
  const error = await failure(atOnce({ ...app, tries: 2 }));
  expect(error.code).toBe('operation_crashed');
  expect(error.message).toContain(`change source: ${said}, in 2 of 2 attempts`);
});

describe.concurrent('atOnce, when an operation crashes at once', () => {
  it('fails after all attempts, and says in how many it crashed', async () => {
    const { count, scenario } = counted(unlocked());
    const error = await failure(atOnce(scenario));
    expect(error.code).toBe('operation_crashed');
    expect(error.message).toBe(
      `${HEADER}\n  change source: got 500, in 39 of 100 attempts\n${ALLOW}`,
    );
    expect(error.cause).toBeUndefined();
    expect(count.given).toBe(4 + 100);
    expect(error.stack?.split(error.message)[1]).toMatch(/^\n +at .*crash\.test\.ts/);
  });

  it('passes when the loser is refused', async () => {
    await expect(atOnce(counter(() => answer(400)))).resolves.toBeUndefined();
  });

  it('counts an error that is not a `TypeError` and has no `Response` as a refusal', async () => {
    const app = counter(() => {
      throw new Error('the identifier changed');
    });
    await expect(atOnce({ ...app, tries: 3 })).resolves.toBeUndefined();
  });

  it('counts a closed connection as a crash', async () => {
    const server = createServer((socket) => socket.once('data', () => socket.destroy()));
    await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
    const address = server.address();
    if (typeof address !== 'object' || address === null) throw new Error('the server has no port');
    const url = `http://127.0.0.1:${address.port}/`;
    const app = counter((attempt) => answer(attempt > 0 ? 503 : 409));
    const scenario = through(app, async (got) =>
      got.status === 503 ? fetch(url, { method: 'POST' }) : got,
    );
    const error = await failure(atOnce({ ...scenario, tries: 2 }));
    server.close();
    expect(error.code).toBe('operation_crashed');
    expect(error.message).toMatch(/\n {2}change source: threw: .+, in 2 of 2 attempts\n/);
    expect(error.cause).toBeInstanceOf(TypeError);
  });

  it.each([
    [500, 'operation_crashed'],
    [409, 'passes'],
  ])('reads the status %i of an error of the typed client', async (status, verdict) => {
    const contract = http.define({
      change: { method: 'POST', path: '/source', responses: { 200: undefined, 409: undefined } },
    });
    const app = counter((attempt) => answer(attempt > 0 ? status : 409));
    const scenario = through(app, (got) =>
      http
        .client({ baseUrl: 'http://counter.test', contract, fetch: async () => got })
        .call('change'),
    );
    const run = atOnce({ ...scenario, tries: 2 });
    if (verdict === 'passes') return expect(run).resolves.toBeUndefined();
    const error = await failure(run);
    expect(error.code).toBe(verdict);
    expect(error.message).toContain('change source: got 500, in 2 of 2 attempts');
    expect(error.cause).toBeInstanceOf(HttpStatusError);
  });

  it('lets a result that no order leaves win, although a crash came first', async () => {
    const app = unlocked();
    const error = await failure(
      atOnce({
        ...app,
        read: (id, data) => (data.attempt === 3 ? 'lost' : app.read(id, data)),
      }),
    );
    expect(error.code).toBe('neither_order');
    expect(error.message).toContain('attempt 3 of 100');
  });

  it('counts a crash of an operation that is sent again', async () => {
    const error = await failure(atOnce({ ...seat({ busy: 409, taken: 500 }), tries: 3 }));
    expect(error.code).toBe('operation_crashed');
    expect(error.message).toBe(`${HEADER}\n  leo books: got 500, in 3 of 3 attempts\n${ALLOW}`);
  });

  it('passes when the same seats refuse with 409', async () => {
    await expect(atOnce({ ...seat({ busy: 409, taken: 409 }), tries: 3 })).resolves.toBeUndefined();
  });

  it('counts an attempt once for an operation that crashes twice in it', async () => {
    const error = await failure(atOnce({ ...seat({ busy: 500, taken: 500 }), tries: 3 }));
    expect(error.message).toBe(
      `${HEADER}\n  ana books: got 500, in 3 of 3 attempts\n  leo books: got 500, in 3 of 3 attempts\n${ALLOW}`,
    );
  });

  it('has a line for each operation, and the cause of the first crash', async () => {
    const thrown: Error[] = [];
    const fail = (name: string) => {
      const response = answer(name === 'ana' ? 500 : 503);
      const error = Object.assign(new Error('unavailable'), { response });
      thrown.push(error);
      throw error;
    };
    const error = await failure(atOnce({ ...flaky({ ana: [2], leo: [1, 3], fail }), tries: 4 }));
    expect(error.message).toBe(
      `${HEADER}\n  ana saves: got 500, in 1 of 4 attempts\n  leo saves: got 503, in 2 of 4 attempts\n${ALLOW}`,
    );
    expect(error.cause).toBe(thrown[0]);
  });
});

describe.concurrent('atOnce, when an operation crashes without concurrency', () => {
  it('fails before sending both at once, and names the order', async () => {
    const { count, scenario } = counted(counter(() => answer(500)));
    const error = await failure(atOnce(scenario));
    expect(error.code).toBe('operation_crashed');
    expect(error.message).toBe(
      `\`change source\` crashed in \`change identifier\` then \`change source\`, without sending both at once. It got 500.\n${ALLOW}`,
    );
    expect(count.given).toBe(4);
  });

  it('sees a crash in the second run of an order', async () => {
    const error = await failure(atOnce(counter((attempt) => answer(attempt === 0 ? 500 : 409))));
    expect(error.code).toBe('operation_crashed');
  });

  it('keeps `scenario_failed` for an operation that crashes in both orders', async () => {
    const app = counter(() => answer(400));
    const run = { ...app.run, 'change source': () => answer(500) };
    const error = await failure(atOnce({ ...app, run }));
    expect(error.code).toBe('scenario_failed');
    expect(error.message).toContain('`change source` is refused in both orders');
    expect(error.message).toContain('got 500');
  });
});

describe.concurrent('atOnce with `allowCrashes`', () => {
  const allowed = { tries: 3, allowCrashes: true };

  it.each([
    ['one order', () => atOnce({ ...counter(() => answer(500)), ...allowed })],
    ['the attempts', () => atOnce({ ...unlocked(), ...allowed })],
    ['the operations sent again', () => atOnce({ ...seat({ busy: 500, taken: 500 }), ...allowed })],
  ])('takes a crash in %s as a refusal', async (_, run) => {
    await expect(run()).resolves.toBeUndefined();
  });
});
