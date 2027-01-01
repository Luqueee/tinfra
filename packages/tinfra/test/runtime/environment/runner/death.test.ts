import { expect, it } from 'vitest';
import { tinfra } from '../../../../src/runtime/environment';
import type { Runner } from '../../../../src/runtime/environment';
import type { Resource } from '../../../../src/runtime/resources';

/** A promise that the test settles. */
function settleable<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<T>((onValue, onError) => {
    resolve = onValue;
    reject = onError;
  });
  return {
    promise,
    resolve: (value: T) => resolve(value),
    reject: (cause: Error) => reject(cause),
  };
}

/** A resource whose lease dies when the test says so. */
function mortal() {
  const dead = settleable<never>();
  const started = settleable<void>();
  const resource = {
    kind: 'test',
    config: {},
    inputs: {},
    provider: {
      kind: 'test',
      ownership: 'owned',
      outputs: [],
      acquire: async () => ({
        outputs: {},
        failed: (started.resolve(), dead.promise),
        ready: async () => {},
        release: async () => {},
      }),
    },
  } as const satisfies Resource;
  return { resource, up: started.promise, die: dead.reject };
}

function file<B>(project: { test(runner: Runner): B }) {
  const bodies = new Map<string, () => unknown>();
  const declare = (name: string, _options: object, fn: () => unknown) => void bodies.set(name, fn);
  const closing: (() => unknown)[] = [];
  const runner: Runner = {
    test: Object.assign(declare, { skip: declare, only: declare }),
    afterAll: (fn) => void closing.push(fn),
    connection: () => undefined,
  };
  const run = async (name: string) => bodies.get(name)?.();
  const close = () => Promise.all(closing.map((fn) => fn()));
  return { test: project.test(runner), run, close };
}

const forever = () => new Promise<never>(() => {});

it.each([
  ['a resource it needs', ['db']],
  ['one it asks for later', []],
] as const)('fails the test at once when its fresh copy of %s dies', async (_, needs) => {
  const shared = mortal();
  const own = mortal();
  const project = tinfra
    .bind('shared', shared.resource)
    .bind('db', own.resource, { fresh: 'test' });
  const { test, run, close } = file(project);
  test('dies', { needs: [...needs, 'shared'] }, async (_values, { get }) => {
    await get('db');
    await forever();
  });
  test('lives', { needs: ['shared'] }, () => {});

  const dying = expect(run('dies')).rejects.toMatchObject({
    id: 'db',
    cause: { message: 'db is gone' },
  });
  await own.up;
  own.die(new Error('db is gone'));
  await dying;
  await expect(run('lives')).resolves.toBeUndefined();
  await close();
});

it('fails the test at once when its fresh copy dies while its client opens', async () => {
  const own = mortal();
  const opening = settleable<void>();
  const client = (_outputs: object, { signal }: { signal: AbortSignal }) =>
    new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('the client was cancelled')));
      opening.resolve();
    });
  const project = tinfra.bind('db', own.resource, { fresh: 'test', clientScope: 'test', client });
  const { test, run, close } = file(project);
  test('dies', { needs: ['db'] }, () => {});
  const dying = expect(run('dies')).rejects.toMatchObject({
    id: 'db',
    cause: { message: 'db is gone' },
  });
  await opening.promise;
  own.die(new Error('db is gone'));
  await dying;
  await close();
});

it('reports a death once when it happens while the test runs', async () => {
  const own = mortal();
  const running = settleable<void>();
  const project = tinfra.bind('db', own.resource, { fresh: 'test' });
  const { test, run, close } = file(project);
  test('dies', { needs: ['db'] }, () => {
    running.resolve();
    return forever();
  });
  const dying = expect(run('dies')).rejects.toMatchObject({ id: 'db' });
  await running.promise;
  own.die(new Error('db is gone'));
  await dying;
  await close();
});
