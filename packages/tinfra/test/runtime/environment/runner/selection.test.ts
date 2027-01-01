import { expect, it } from 'vitest';
import { external } from '../../../../src/infrastructure';
import { tinfra } from '../../../../src/runtime/environment';
import type { Runner } from '../../../../src/runtime/environment';

const opened: string[] = [];
const resource = (name: string) => external({ url: name });
const client = (name: string) => ({
  client: async () => void opened.push(name),
});
const project = tinfra
  .bind('db', resource('db'), client('db'))
  .bind('cache', resource('cache'), client('cache'));

/** A runner that keeps the tests of a file, to run one by name. */
function manual() {
  const bodies = new Map<string, () => unknown>();
  const declare = (kind: string) => (name: string, _options: object, fn: () => unknown) =>
    void bodies.set(`${kind}${name}`, fn);
  const runner: Runner = {
    test: Object.assign(declare(''), { skip: declare('skip '), only: declare('only ') }),
    afterAll: () => {},
    connection: () => undefined,
  };
  const run = async (name: string) => bodies.get(name)?.();
  return { runner, run };
}

function file() {
  const { runner, run } = manual();
  return { test: project.test(runner), run };
}

it('starts nothing for an empty callback, and only what is asked for otherwise', async () => {
  opened.length = 0;
  const { test, run } = file();
  const seen: string[][] = [];
  const shared = ({ db }: { db: { url: string } }) => void seen.push([db.url]);
  test('empty', () => {});
  await run('empty');
  expect(opened).toEqual([]);
  // A callback declared elsewhere, registered twice.
  for (const name of ['a', 'b']) test(name, shared);
  await run('a');
  await run('b');
  expect(seen).toEqual([['db'], ['db']]);
  expect(opened).toEqual(['db']);
});

it('adds what `get` asks for to what the test already has', async () => {
  const { test, run } = file();
  let got: string | undefined;
  test('a', { needs: ['db'] }, async (_values, { get }) => {
    got = (await get('cache')).url;
  });
  await run('a');
  expect(got).toBe('cache');
});

it('fails a callback it cannot read with what to write, starting nothing', async () => {
  opened.length = 0;
  const { test, run } = file();
  let ran = false;
  test('opaque', (values) => {
    ran = values !== undefined;
  });
  test.skip('skipped', (values) => values);
  test.only('only', (values) => values);
  for (const name of ['opaque', 'only only'])
    await expect(run(name)).rejects.toMatchObject({
      code: 'needs_required',
      message: expect.stringContaining("pass { needs: ['api'] }") as unknown,
    });
  expect([ran, opened]).toEqual([false, []]);
});

it('keeps what did not fail available after a request in which something else failed', async () => {
  const builds: string[] = [];
  const each = { scope: 'test' } as const;
  const record = (name: string) => () => {
    builds.push(name);
    if (name === 'broken') throw new Error('broken on purpose');
    return name;
  };
  const t = tinfra
    .value('fine', record('fine'), each)
    .value('broken', record('broken'), each)
    .value('later', () => 'later', each);
  const { runner, run } = manual();
  let got: unknown;
  t.test(runner)('a', { needs: [] }, async (_, { get }) => {
    for (const attempt of [1, 2])
      await expect(get(['fine', 'broken', 'later']), `${attempt}`).rejects.toThrow('on purpose');
    got = await get(['fine', 'later']);
  });
  await run('a');
  expect(got).toEqual(['fine', 'later']);
  expect(builds).toEqual(['fine', 'broken']);
});
