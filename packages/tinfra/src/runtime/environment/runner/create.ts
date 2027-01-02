import { Effect, Exit, Result } from 'effect';
import {
  closeFailed,
  fileReporter,
  limitSignal,
  managedConnection,
  needsRequired,
  throwNews,
} from '../core';
import type { Attachable, State, TestFile, TestScope } from '../core';
import type {
  Bindings,
  TinfraRegister,
  TinfraTest,
  Get,
  Names,
  Runner,
  RunnerTest,
  Selected,
  TestContext,
} from '../types';
import { signatureNeeds } from './signature';

async function runScoped(
  open: () => Promise<TestScope>,
  fn: (scope: TestScope) => unknown,
  name: string,
) {
  let cleanupError: unknown;
  let cleanupFailed = false;
  const program = Effect.scoped(
    Effect.gen(function* () {
      const scope = yield* Effect.acquireRelease(
        Effect.tryPromise({ try: open, catch: (error) => error }),
        (owned, exit) =>
          Effect.tryPromise({
            try: () => owned.close({ failed: Exit.isFailure(exit), name }),
            catch: (error) => error,
          }).pipe(
            Effect.catch((error) =>
              Effect.sync(() => {
                cleanupFailed = true;
                cleanupError = error;
              }),
            ),
          ),
      );
      yield* Effect.tryPromise({ try: async () => fn(scope), catch: (error) => error });
    }),
  );
  const result = await Effect.runPromise(Effect.result(program));
  const failure = Result.isFailure(result) ? result.failure : undefined;
  const cleanup = async () => {
    if (cleanupFailed) throwNews(cleanupError, failure);
  };
  if (Result.isFailure(result)) await closeFailed(result.failure, cleanup);
  await cleanup();
}

/** `get`, of a test and of a script: one binding, or several in the order asked. */
export function getOf<B extends Bindings>(resources: {
  get(names: readonly string[]): Promise<readonly unknown[]>;
}): Get<B> {
  function get<N extends Names<B>>(name: N): Promise<Selected<B, N>[N]>;
  function get<const N extends readonly Names<B>[]>(
    names: N,
  ): Promise<{ [I in keyof N]: Selected<B, N[I]>[N[I]] }>;
  async function get(selection: string | readonly string[]) {
    if (typeof selection !== 'string') return resources.get(selection);
    const [value] = await resources.get([selection]);
    return value;
  }
  return get;
}

/** The bindings a test asks for: those it says, or those its callback destructures. */
function neededBy(
  name: string,
  needs: readonly string[] | undefined,
  fn: (...args: never[]) => unknown,
): readonly string[] {
  const found = needs ?? signatureNeeds(fn);
  if (found) return found;
  throw needsRequired(name);
}

/** Closes the file; a failure to open was already reported by the tests. */
async function closeOpened(pending: Promise<TestFile>): Promise<void> {
  const program = Effect.gen(function* () {
    const result = yield* Effect.result(
      Effect.tryPromise({ try: () => pending, catch: (error) => error }),
    );
    if (Result.isSuccess(result))
      yield* Effect.tryPromise({ try: () => result.success.close(), catch: (error) => error });
  });
  const result = await Effect.runPromise(Effect.result(program));
  if (Result.isFailure(result)) throw result.failure;
}

/** Any callback of a test, before its types. */
type Body = (values: never, context: never) => unknown;

type TestOptions<O> = O & { readonly needs?: readonly string[] };

/** Connects a project to a runner; see `Tinfra.test`. */
export function createTest<B extends Bindings, O extends object>(
  t: Attachable,
  runner: Runner<O>,
  { hookTimeoutMs, limits }: { readonly hookTimeoutMs: number; readonly limits: State['limits'] },
): TinfraTest<B, O> {
  let opened: Promise<TestFile> | undefined;
  // Opened by the first test that runs, never while the file is still declaring its tests.
  const reporter = fileReporter(() => runner.connection());
  const open = async () =>
    (opened ??= reporter.opened().then(() => t.openFile(managedConnection(runner.connection()))));
  const close = async () => {
    if (!opened) return;
    try {
      await closeOpened(opened);
    } finally {
      await reporter.closed();
    }
  };
  runner.afterAll(() => reporter.told(close), hookTimeoutMs);
  const run = async (name: string, needs: readonly string[], fn: Body, ends?: AbortSignal) => {
    const file = await open();
    const signal = ends ?? new AbortController().signal;
    // For a check without faults that is given this signal.
    limitSignal(signal, limits);
    await runScoped(
      () => file.test(needs, ends),
      (scope) => {
        const context: TestContext<B> = { signal, get: getOf<B>(scope) };
        return scope.guard(async (): Promise<unknown> =>
          Reflect.apply(fn, undefined, [scope.values, context]),
        );
      },
      name,
    );
  };
  const register = (declare: RunnerTest<O>): TinfraRegister<B, O> => {
    return (name: string, second: Body | TestOptions<O>, third?: Body) => {
      const options: TestOptions<object> = typeof second === 'function' ? {} : second;
      const fn = typeof second === 'function' ? second : third;
      if (!fn) throw new TypeError('Expected a Tinfra test callback');
      const body = async (context?: { readonly signal?: AbortSignal }) =>
        reporter.told(() => run(name, neededBy(name, options.needs, fn), fn, context?.signal));
      Reflect.apply(declare, undefined, [name, options, body]);
    };
  };
  return Object.assign(register(runner.test), {
    skip: register(runner.test.skip),
    only: register(runner.test.only),
  });
}
