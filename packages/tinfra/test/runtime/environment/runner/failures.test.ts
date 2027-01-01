import { expect, it } from 'vitest';
import { external } from '../../../../src/infrastructure';
import { tinfra } from '../../../../src/runtime/environment';
import type { Runner } from '../../../../src/runtime/environment';
import { ref } from '../../../../src/runtime/resources';
import type { Resource } from '../../../../src/runtime/resources';

const started: string[] = [];

/** A resource that counts its starts, and fails the first one when `broken`. */
function counted(name: string, inputs: Resource['inputs'] = {}, broken = false) {
  let failures = broken ? 1 : 0;
  return {
    kind: 'test',
    config: {},
    inputs,
    provider: {
      kind: 'test',
      ownership: 'owned',
      outputs: ['url'],
      acquire: async () => {
        started.push(name);
        if (failures-- > 0) throw new Error(`${name} does not start`);
        return { outputs: { url: name }, ready: async () => {}, release: async () => {} };
      },
    },
  } as const satisfies Resource;
}

async function runTest<B>(
  project: { test(runner: Runner): B },
  declare: (test: B) => void,
): Promise<void> {
  let body: (() => unknown) | undefined;
  const closing: (() => unknown)[] = [];
  const keep = (_name: string, _options: object, fn: () => unknown) => void (body = fn);
  const runner: Runner = {
    test: Object.assign(keep, { skip: keep, only: keep }),
    afterAll: (fn) => void closing.push(fn),
    connection: () => undefined,
  };
  declare(project.test(runner));
  await body?.();
  await Promise.all(closing.map((fn) => fn()));
}

it('keeps a dependency that failed for what depends on it, also in concurrent requests', async () => {
  started.length = 0;
  const db = counted('db', {}, true);
  const project = tinfra
    .bind('db', db, { fresh: 'test' })
    .bind('api', counted('api', { DB: ref(db, 'url') }))
    .bind('other', external({ url: 'other' }));

  await runTest(project, (test) =>
    test('a', { needs: [] }, async (_values, { get }) => {
      await expect(get('api')).rejects.toThrow('db');
      const again = await Promise.allSettled([get('api'), get('api'), get('db')]);
      expect(again.map((result) => result.status)).toEqual(['rejected', 'rejected', 'rejected']);
      await expect(get('other')).resolves.toEqual({ url: 'other' });
    }),
  );
  expect(started).toEqual(['db']);
});

it('never starts again what is up because the client of another one failed', async () => {
  started.length = 0;
  const b = counted('b');
  const project = tinfra
    .bind('a', counted('a'), { fresh: 'test', client: async () => 'client of a' })
    .bind('b', b, {
      fresh: 'test',
      client: async (): Promise<string> => {
        throw new Error('no client');
      },
    })
    .bind('api', counted('api', { B: ref(b, 'url') }));

  await runTest(project, (test) =>
    test('a', { needs: [] }, async (_values, { get }) => {
      await expect(get(['b', 'a'])).rejects.toThrow('no client');
      const [a, again, failed, dependent] = await Promise.allSettled([
        get('a'),
        get('a'),
        get('b'),
        get('api'),
      ]);
      expect(a).toMatchObject({ value: { client: 'client of a' } });
      expect(again).toEqual(a);
      expect(failed.status).toBe('rejected');
      expect(dependent.status).toBe('fulfilled');
    }),
  );
  expect(started.toSorted()).toEqual(['a', 'api', 'b']);
});
