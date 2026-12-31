import type { onDemand } from '../core';
import type { Bindings, Get, Names, Requested, Running, Selected } from '../types';
import { closeFailed } from '../core';
import { useOf } from './create';

/** Makes the owner of one script. */
type Create = () => ReturnType<typeof onDemand>;

const interrupts = ['SIGINT', 'SIGTERM'] as const;
const noop = () => undefined;

// The listener of `open` replaced Node's default exit, so the signal is raised again once stopped.
const raise = (signal: NodeJS.Signals | undefined) => signal && process.kill(process.pid, signal);

interface Asked {
  readonly needs: readonly string[];
  readonly signal?: AbortSignal;
}

interface Stack<B extends Bindings> {
  /** What `needs` asked for, in its order. */
  readonly got: readonly unknown[];
  readonly get: Get<B>;
  /** Aborts when the stack is interrupted or what is up dies. */
  readonly signal: AbortSignal;
  readonly interrupted: Promise<never>;
  /** Runs `work` while what is up stays up. */
  readonly guard: ReturnType<typeof onDemand>['guard'];
  /** From here on the death of what is up aborts `signal` and calls `then`. */
  readonly watch: (then: () => void) => void;
  /** `primary` is the error the caller is about to throw. */
  readonly stop: (failed: boolean, primary?: unknown) => Promise<void>;
}

/** Interrupts on SIGINT, SIGTERM and `signal`; returns how to stop listening. */
function listen(
  signal: AbortSignal | undefined,
  interrupt: (reason: unknown, from?: NodeJS.Signals) => void,
) {
  const detach: (() => void)[] = interrupts.map((name) => {
    const listener = () => interrupt(new Error(`Interrupted by ${name}`), name);
    process.once(name, listener);
    return () => void process.off(name, listener);
  });
  if (signal) {
    const listener = () => interrupt(signal.reason);
    signal.addEventListener('abort', listener, { once: true });
    detach.push(() => signal.removeEventListener('abort', listener));
  }
  return detach;
}

/**
 * Opens a stack on the same on-demand acquisition a test without `needs` uses: `needs` first, the rest
 * when `get` asks. SIGINT, SIGTERM and `signal` stop it; `onInterrupt` then decides what happens next.
 */
async function open<B extends Bindings>(
  create: Create,
  { needs, signal }: Asked,
  onInterrupt: (from: NodeJS.Signals | undefined) => void,
): Promise<Stack<B>> {
  signal?.throwIfAborted();
  const resources = create();
  const cancelled = new AbortController();
  let reject: (reason: unknown) => void = noop;
  // The lib target predates Promise.withResolvers.
  const interrupted = new Promise<never>((_, fail) => (reject = fail));
  interrupted.catch(noop); // nobody may be racing it when the interrupt arrives
  const detach = listen(signal, (reason, from) => {
    reject(reason);
    resources.cancel(reason);
    cancelled.abort(reason);
    onInterrupt(from);
  });
  let stopped: Promise<void> | undefined;
  const stop = (failed: boolean, primary?: unknown) =>
    (stopped ??= (async () => {
      for (const undo of detach) undo();
      await resources.close({ name: 'stack', failed }, primary);
    })());
  let got: readonly unknown[] = [];
  try {
    if (needs.length) got = await Promise.race([resources.get(needs), interrupted]);
    cancelled.signal.throwIfAborted();
  } catch (error) {
    return closeFailed(error, () => stop(true, error));
  }
  const watch = (then: () => void) =>
    void detach.push(
      resources.onDeath(() => {
        cancelled.abort();
        then();
      }),
    );
  const get = useOf<B>(resources);
  const { guard } = resources;
  return { got, get, signal: cancelled.signal, interrupted, guard, watch, stop };
}

/** The values of `needs` by name; `Running` gives them their types. */
function selected<B extends Bindings, N extends readonly Names<B>[]>(
  names: N,
  got: readonly unknown[],
): Requested<Selected<B, N[number]>, N>;
function selected(names: readonly string[], got: readonly unknown[]) {
  return Object.freeze(Object.fromEntries(names.map((name, index) => [name, got[index]])));
}

/** A stack that lives until closed; an interrupt or a death releases it too. */
async function started<B extends Bindings>(create: Create, asked: Asked) {
  let stack: Stack<B> | undefined;
  let early: NodeJS.Signals | undefined;
  try {
    stack = await open<B>(create, asked, (from) => {
      // Before `open` returns it tears down by itself on the rejected race; raise afterwards.
      if (!stack) early = from;
      else if (from) void stack.stop(true).finally(() => raise(from));
      // Who aborted the signal gets what failed from `close`.
      else void stack.stop(true).catch(noop);
    });
  } catch (error) {
    raise(early);
    throw error;
  }
  const opened = stack;
  // Nobody is waiting on an open stack: it releases itself, and `close` reports the death.
  opened.watch(() => void opened.stop(true).catch(noop));
  let delivered: Promise<void> | undefined;
  // A failure is delivered once: a later close, or the exit of `await using`, only waits.
  const close = () => {
    if (delivered) return delivered.then(noop, noop);
    delivered = opened.stop(false);
    return delivered;
  };
  return { got: opened.got, get: opened.get, close };
}

/** `Tinfra.start`. */
export function startOf<B extends Bindings>(create: Create): Running<B>['start'] {
  return async <const N extends readonly Names<B>[]>(options: {
    readonly needs: N;
    readonly signal?: AbortSignal;
  }) => {
    const { got, get, close } = await started<B>(create, options);
    const values = selected<B, N>(options.needs, got);
    return { values, get, close, [Symbol.asyncDispose]: close };
  };
}

/** `Tinfra.run`: the stack lives while `fn` runs and is always released afterwards. */
export function runOf<B extends Bindings>(create: Create): Running<B>['run'] {
  return async <const N extends readonly Names<B>[], R>(
    options: { readonly needs: N; readonly signal?: AbortSignal },
    fn: (
      values: Requested<Selected<B, N[number]>, N>,
      context: { readonly get: Get<B>; readonly signal: AbortSignal },
    ) => R,
  ): Promise<Awaited<R>> => {
    const stack = await open<B>(create, options, noop);
    stack.watch(noop);
    let result: Awaited<R>;
    try {
      const values = selected<B, N>(options.needs, stack.got);
      const context = { get: stack.get, signal: stack.signal };
      result = await stack.guard(() => Promise.race([fn(values, context), stack.interrupted]));
    } catch (error) {
      return closeFailed(error, () => stack.stop(true, error));
    }
    await stack.stop(false);
    return result;
  };
}
