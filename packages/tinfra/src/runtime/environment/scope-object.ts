import { TinfraError } from '../errors';
import { cleanupDeadline, refsOf } from '../resources';
import type { Plugin, Resource } from '../resources';
import { closeFailed, openChild, openSession, present, standaloneFailure, throwNews } from './core';
import type { Attachable, Open, Presented, State, TestFile, TestScope } from './core';
import type { CloseOptions, Tinfra, ViewOf } from './types';

export interface OpenOptions {
  readonly plugins?: readonly Plugin[];
  readonly signal?: AbortSignal;
}

/** Keep methods on their original receiver, even on a frozen controller with private fields. */
function disposableView(view: object, close: () => Promise<void>) {
  const dispose = Symbol.asyncDispose;
  const wrapper =
    typeof view === 'function'
      ? (...args: unknown[]): unknown => Reflect.apply(view, undefined, args)
      : {};
  return new Proxy(Object.assign(wrapper, { [Symbol.asyncDispose]: close }), {
    get(_target, key) {
      if (key === dispose) return close;
      const member: unknown = Reflect.get(view, key);
      if (typeof member !== 'function' || key === 'constructor') return member;
      // A manual alias of the disposer must close the whole owner too.
      if (key === 'close' && member === Reflect.get(view, dispose)) return close;
      const bound: unknown = member.bind(view);
      return bound;
    },
    set: (_target, key, value: unknown) => key !== dispose && Reflect.set(view, key, value),
    deleteProperty: (_target, key) => key !== dispose && Reflect.deleteProperty(view, key),
    has: (_target, key) => key === dispose || key in view,
    getPrototypeOf: () => Reflect.getPrototypeOf(view),
    ownKeys: () => [...Reflect.ownKeys(view).filter((key) => key !== dispose), dispose],
    getOwnPropertyDescriptor(target, key) {
      if (key === dispose) return Reflect.getOwnPropertyDescriptor(target, key);
      const property = Reflect.getOwnPropertyDescriptor(view, key);
      return property && { ...property, configurable: true };
    },
  });
}

function needsProject(resource: Resource): boolean {
  return (
    Boolean(resource.dependsOn?.length) ||
    Object.values(resource.inputs).some(
      (input) => typeof input !== 'string' && refsOf(input).length > 0,
    )
  );
}

/** Opens one resource through the same owner as a script, without mutating its lease or outputs. */
export function standalone(root: Tinfra) {
  function open<R extends Resource>(
    resource: R,
    options?: OpenOptions,
  ): Promise<ViewOf<R> & AsyncDisposable>;
  async function open(resource: Resource, { plugins = [], signal }: OpenOptions = {}) {
    signal?.throwIfAborted();
    if (needsProject(resource))
      throw new TinfraError(
        'unknown_binding',
        'open() needs a self-contained resource. Bind it and its dependencies to a project instead.',
      );
    let project = root;
    for (const plugin of plugins) project = project.use(plugin);
    const handle = await project
      .bind('resource', resource)
      .start({ needs: ['resource'], ...(signal ? { signal } : {}) })
      .catch((error: unknown) => {
        if (signal?.aborted && Object.is(signal.reason, error)) throw error;
        return standaloneFailure(error);
      });
    const close = () => handle.close();
    try {
      const value = handle.values.resource;
      return resource.provider.local
        ? disposableView(value, close)
        : { ...value, [Symbol.asyncDispose]: close };
    } catch (error) {
      return closeFailed(error, close);
    }
  }
  return open;
}

/** One test: a scope of its own inside the file's suite, which grows as the test asks. */
async function openTest(
  suite: Open,
  needs: readonly string[],
  ends: AbortSignal | undefined,
): Promise<TestScope> {
  const test = await openChild(suite, 'test', [], { ends });
  const get = async (names: readonly string[]) => {
    await test.extend(names);
    return names.map((name) => test.all.get(name));
  };
  const got = await test
    .guard(() => get(needs))
    .catch((error: unknown) =>
      closeFailed(error, () =>
        test.close({ failed: true }).catch((closing: unknown) => throwNews(closing, error)),
      ),
    );
  return {
    values: Object.freeze(Object.fromEntries(needs.map((name, index) => [name, got[index]]))),
    get,
    guard: (work) => test.guard(work),
    close: (options) => test.close(options),
  };
}

/** The session and suite scopes of a test file. Undoing a failure to open them has one deadline. */
async function openTestFile(state: State, connection?: string): Promise<TestFile> {
  const session = await openSession(state, [], connection === undefined ? {} : { connection });
  const deadline = cleanupDeadline(state.cleanupTimeoutMs);
  const suite = await openChild(session, 'suite', [], { deadline }).catch((error: unknown) =>
    closeFailed(error, () => session.close(undefined, deadline)),
  );
  return {
    test: (needs, ends) => openTest(suite, needs, ends),
    close: () => session.close(),
  };
}

/** What a runner opens its test files with; `state` is read when a file opens. */
export function testFiles(state: () => State): Attachable {
  return { openFile: (connection) => openTestFile(state(), connection) };
}

/** A session or suite scope that a direct session hands over, with its views of the clients. */
export async function presented(open: Open, inherited?: Presented): Promise<object> {
  const views = await present(open, inherited).catch((error: unknown) =>
    closeFailed(error, () => open.close({ failed: true })),
  );
  return plain(open, views);
}

/** The untyped scope object; `Root` gives it its public type through overloads. */
function plain(open: Open, views?: Presented): object {
  const values: Record<string, unknown> = {};
  for (const name of open.names) {
    if (open.all.has(name)) values[name] = views?.get(name)?.view ?? open.all.get(name);
    else {
      const deferred = open.plan.deferred.get(name);
      if (deferred)
        Object.defineProperty(values, name, {
          enumerable: true,
          get() {
            throw new TinfraError(
              'scope_violation',
              `Resource "${name}" is not available in a ${open.kind} scope; it starts per ${deferred}`,
            );
          },
        });
    }
  }
  return {
    kind: open.kind,
    values: Object.freeze(values),
    ...(open.kind === 'session'
      ? {
          suite: async (names: readonly string[]) =>
            presented(await openChild(open, 'suite', names), views),
        }
      : {}),
    ...(open.kind === 'test'
      ? {}
      : { test: async (names: readonly string[]) => plain(await openChild(open, 'test', names)) }),
    close: (options?: CloseOptions) => open.close(options),
    [Symbol.asyncDispose]: () => open.close(),
  };
}
