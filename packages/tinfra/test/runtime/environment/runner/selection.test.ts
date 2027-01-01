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

function file() {
  const bodies = new Map<string, () => unknown>();
  const declare = (kind: string) => (name: string, _options: object, fn: () => unknown) =>
    void bodies.set(`${kind}${name}`, fn);
  const runner: Runner = {
    test: Object.assign(declare(''), { skip: declare('skip '), only: declare('only ') }),
    afterAll: () => {},
    connection: () => undefined,
  };
  const run = async (name: string) => bodies.get(name)?.();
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
