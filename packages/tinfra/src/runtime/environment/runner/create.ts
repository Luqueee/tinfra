import { Effect, Exit, Result } from 'effect';
import { openScopes } from '../core';
import type { onDemand } from '../core';
import type {
  Bindings,
  TinfraRegister,
  TinfraTest,
  TinfraTestOptions,
  UseBindings,
  Names,
  Runner,
  RunnerTest,
  Scope,
  Selected,
  SessionOutputs,
  SessionScope,
  SuiteScope,
  TestContext,
} from '../types';

/** The part of a `Tinfra` that connects it to a runner: opening the session scope. */
export interface Attachable<B extends Bindings> {
  session(
    names: readonly Names<B>[],
    options: { readonly outputs: SessionOutputs },
  ): Promise<SessionScope<B, Names<B>>>;
}

/** Closes after a failure; a cleanup that fails too is reported with it, never instead of it. */
export async function closeFailed(error: unknown, close: () => Promise<unknown>): Promise<never> {
  await close().catch((cleanupError: unknown) => {
    throw new AggregateError([error, cleanupError], 'Execution and cleanup failed', {
      cause: error,
    });
  });
  throw error;
}

export async function runScoped<B extends Bindings, N extends Names<B>>(
  open: () => Promise<Scope<B, N>>,
  fn: (values: Scope<B, N>['values']) => unknown,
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
      yield* Effect.tryPromise({ try: async () => fn(scope.values), catch: (error) => error });
    }),
  );
  const result = await Effect.runPromise(Effect.result(program));
  const cleanup = async () => {
    if (cleanupFailed) throw cleanupError;
  };
  if (Result.isFailure(result)) await closeFailed(result.failure, cleanup);
  await cleanup();
}

/** The `use` of a test without `needs` and of a stack: acquires the binding, and what it needs, on first ask. */
export function useOf<B extends Bindings>(resources: ReturnType<typeof onDemand>): UseBindings<B> {
  function use<N extends Names<B>>(name: N): Promise<Selected<B, N>[N]>;
  function use<const N extends readonly Names<B>[]>(
    names: N,
  ): Promise<{ [I in keyof N]: Selected<B, N[I]>[N[I]] }>;
  async function use(selection: string | readonly string[]) {
    if (typeof selection !== 'string') return resources.get(selection);
    const [value] = await resources.get([selection]);
    return value;
  }
  return use;
}

/** The signal is always there, so a test can pass it on without asking which runner it has. */
const contextOf = ({ signal }: Partial<TestContext> = {}): TestContext => ({
  signal: signal ?? new AbortController().signal,
});

async function standalone(
  create: () => ReturnType<typeof onDemand>,
  fn: (values: never, context: TestContext) => unknown,
  name: string,
  context: TestContext,
) {
  const resources = create();
  const values = new Proxy(
    { use: useOf(resources) },
    {
      get(target, key, receiver) {
        if (key === 'use') return Reflect.get(target, key, receiver);
        throw new Error(
          `Binding "${String(key)}" is inferred only by tinfra test, for a test declared in the same file; pass { needs } or call use(name)`,
        );
      },
    },
  );
  try {
    await Reflect.apply(fn, undefined, [values, context]);
  } catch (error) {
    await closeFailed(error, () => resources.close({ name, failed: true }));
  }
  await resources.close({ name, failed: false });
}

/** Closes the session if it opened; a failure to open was already reported by the tests. */
async function closeOpened(
  pending: Promise<{ session: { close(): Promise<void> } }> | undefined,
): Promise<void> {
  if (!pending) return;
  const program = Effect.gen(function* () {
    const result = yield* Effect.result(
      Effect.tryPromise({ try: () => pending, catch: (error) => error }),
    );
    if (Result.isSuccess(result))
      yield* Effect.tryPromise({
        try: () => result.success.session.close(),
        catch: (error) => error,
      });
  });
  const result = await Effect.runPromise(Effect.result(program));
  if (Result.isFailure(result)) throw result.failure;
}

/** Connects a project to a runner; see `Tinfra.test`. */
export function createTest<B extends Bindings, O extends object>(
  t: Attachable<B>,
  runner: Runner<O>,
  local: () => ReturnType<typeof onDemand>,
): TinfraTest<B, O> {
  const wanted = new Set<Names<B>>();
  let opened:
    | Promise<{ session: SessionScope<B, Names<B>>; suite: SuiteScope<B, Names<B>> }>
    | undefined;
  // Opened by the first test that runs: by then the file has declared every test, so `wanted` is complete.
  const open = () => (opened ??= openScopes(t, () => runner.outputs(), [...wanted]));
  runner.afterAll(() => closeOpened(opened));
  const register =
    (run: RunnerTest<O>, skipped = false): TinfraRegister<B, O> =>
    <const N extends readonly Names<B>[]>(
      name: string,
      options: TinfraTestOptions<N, O> | ((values: never, context: TestContext) => unknown),
      fn?: (values: Selected<B, N[number]>, context: TestContext) => unknown,
    ) => {
      if (typeof options === 'function') {
        const body = (context?: Partial<TestContext>) =>
          standalone(local, options, name, contextOf(context));
        Reflect.apply(run, undefined, [name, {}, body]);
        return;
      }
      if (fn === undefined) throw new TypeError('Expected a Tinfra test callback');
      if (!skipped) for (const binding of options.needs) wanted.add(binding);
      run(name, options, (context) =>
        runScoped(
          async () => (await open()).suite.test(options.needs),
          (values) => fn(values, contextOf(context)),
          name,
        ),
      );
    };
  return Object.assign(register(runner.test), {
    skip: register(runner.test.skip, true),
    only: register(runner.test.only),
  });
}
