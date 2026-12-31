import { TinfraError } from '../errors';
import { cleanupDeadline } from '../resources';
import type { Plugin, Resource } from '../resources';
import { closeFailed, openChild, openSession } from './core';
import type { Attachable, Open, State } from './core';
import type {
  Bindings,
  CloseOptions,
  Names,
  SessionOutputs,
  SessionScope,
  SuiteScope,
  Tinfra,
  ViewOf,
} from './types';

interface OpenOptions {
  readonly plugins?: readonly Plugin[];
  readonly signal?: AbortSignal;
}

/** A lone provider has no binding name to diagnose. Keep its own error unless cleanup failed too. */
function standaloneFailure(error: unknown): never {
  if (
    TinfraError.is(error) &&
    error.code === 'resource_failed' &&
    'cleanup' in error &&
    Array.isArray(error.cleanup) &&
    error.cleanup.length === 0 &&
    TinfraError.is(error.cause)
  )
    throw error.cause;
  throw error;
}

/** Keep methods on their original receiver, even on a frozen controller with private fields. */
function disposableView(view: object, close: () => Promise<void>) {
  const dispose: unknown = Reflect.get(view, Symbol.asyncDispose);
  return new Proxy({ ...view, [Symbol.asyncDispose]: close }, {
    get(_target, key) {
      if (key === Symbol.asyncDispose) return close;
      const member: unknown = Reflect.get(view, key);
      if (key === 'close' && typeof dispose === 'function' && member === dispose) return close;
      return typeof member === 'function' ? member.bind(view) : member;
    },
    has: (_target, key) => key === Symbol.asyncDispose || key in view,
    getPrototypeOf: () => Reflect.getPrototypeOf(view),
  });
}

/** Opens one resource through the same owner as a script, without mutating its lease or outputs. */
export function standalone(root: Tinfra) {
  function open<R extends Resource>(
    resource: R,
    options?: OpenOptions,
  ): Promise<ViewOf<R> & AsyncDisposable>;
  async function open(resource: Resource, { plugins = [], signal }: OpenOptions = {}) {
    let project = root;
    for (const plugin of plugins) project = project.use(plugin);
    const handle = await project.bind('resource', resource)
      .start({ needs: ['resource'], ...(signal ? { signal } : {}) })
      .catch(standaloneFailure);
    const value = handle.values.resource;
    return resource.provider.local
      ? disposableView(value, handle.close)
      : { ...value, [Symbol.asyncDispose]: handle.close };
  }
  return open;
}

function openTestFile<B extends Bindings>(
  state: State,
  names: readonly Names<B>[],
  outputs: SessionOutputs,
): Promise<{ session: SessionScope<B, Names<B>>; suite: SuiteScope<B, Names<B>> }>;
/** The session and suite scopes of a test file. Undoing a failure to open them has one deadline. */
async function openTestFile(state: State, names: readonly string[], outputs: SessionOutputs) {
  const session = await openSession(state, names, { outputs });
  const deadline = cleanupDeadline(state.cleanupTimeoutMs);
  const suite = await openChild(session, 'suite', names, { deadline }).catch((error: unknown) =>
    closeFailed(error, () => session.close(undefined, deadline)),
  );
  return { session: plain(session), suite: plain(suite) };
}

/** What a runner opens its test files with; `state` is read when a file opens. */
export function testFiles<B extends Bindings>(state: () => State): Attachable<B> {
  return { openFile: (names, outputs) => openTestFile<B>(state(), names, outputs) };
}

/** The untyped scope object; `Root` gives it its public type through overloads. */
export function plain(open: Open): object {
  const values: Record<string, unknown> = {};
  for (const name of open.names) {
    if (open.all.has(name)) values[name] = open.all.get(name);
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
      ? { suite: async (names: readonly string[]) => plain(await openChild(open, 'suite', names)) }
      : {}),
    ...(open.kind === 'test'
      ? {}
      : { test: async (names: readonly string[]) => plain(await openChild(open, 'test', names)) }),
    close: (options?: CloseOptions) => open.close(options),
    [Symbol.asyncDispose]: () => open.close(),
  };
}
