import type { onDemand } from '../core';
import type { Bindings, StackHandle, StackOptions, StackUse } from '../types';
import { closeFailed } from '../core';
import { useOf } from './create';

const interrupts = ['SIGINT', 'SIGTERM'] as const;
const noop = () => undefined;

// The listener of `open` replaced Node's default exit, so the signal is raised again once stopped.
const raise = (signal: NodeJS.Signals | undefined) => signal && process.kill(process.pid, signal);

interface Stack<B extends Bindings> extends StackUse<B> {
  readonly interrupted: Promise<never>;
  /** Runs `work` while what is up stays up. */
  readonly guard: ReturnType<typeof onDemand>['guard'];
  /** Told once if what is up dies; returns how to stop listening. */
  readonly onDeath: ReturnType<typeof onDemand>['onDeath'];
  /** `primary` is the error the caller is about to throw. */
  readonly stop: (failed: boolean, primary?: unknown) => Promise<void>;
}

/**
 * Opens a stack on the same on-demand acquisition a test without `needs` uses: `needs` first, the rest
 * when `use` asks. SIGINT, SIGTERM and `signal` stop it; `onInterrupt` then decides what happens next.
 */
async function open<B extends Bindings>(
  create: () => ReturnType<typeof onDemand>,
  options: StackOptions,
  onInterrupt: (signal: NodeJS.Signals | undefined) => void,
): Promise<Stack<B>> {
  options.signal?.throwIfAborted();
  const resources = create();
  const detach: (() => void)[] = [];
  let reject: (reason: unknown) => void = noop;
  // The lib target predates Promise.withResolvers.
  const interrupted = new Promise<never>((_, fail) => (reject = fail));
  interrupted.catch(noop); // nobody may be racing it when the interrupt arrives
  const interrupt = (reason: unknown, signal?: NodeJS.Signals) => {
    reject(reason);
    resources.cancel(reason);
    onInterrupt(signal);
  };
  for (const name of interrupts) {
    const listener = () => interrupt(new Error(`Interrupted by ${name}`), name);
    process.once(name, listener);
    detach.push(() => process.off(name, listener));
  }
  const { signal } = options;
  if (signal) {
    const listener = () => interrupt(signal.reason);
    signal.addEventListener('abort', listener, { once: true });
    detach.push(() => signal.removeEventListener('abort', listener));
  }
  let stopped: Promise<void> | undefined;
  const stack = {
    use: useOf<B>(resources),
    interrupted,
    guard: resources.guard,
    onDeath: resources.onDeath,
    stop: (failed: boolean, primary?: unknown) =>
      (stopped ??= (async () => {
        for (const undo of detach) undo();
        await resources.close({ name: 'stack', failed }, primary);
      })()),
  };
  try {
    if (options.needs.length) await Promise.race([resources.get(options.needs), interrupted]);
  } catch (error) {
    return closeFailed(error, () => stack.stop(true, error));
  }
  return stack;
}

/** `Tinfra.run`: the stack lives while `fn` runs and is always released afterwards. */
export async function runStack<B extends Bindings, R>(
  create: () => ReturnType<typeof onDemand>,
  options: StackOptions,
  fn: (stack: StackUse<B>) => R | Promise<R>,
): Promise<Awaited<R>> {
  const stack = await open<B>(create, options, () => undefined);
  let result: Awaited<R>;
  try {
    result = await stack.guard(() => Promise.race([fn({ use: stack.use }), stack.interrupted]));
  } catch (error) {
    return closeFailed(error, () => stack.stop(true, error));
  }
  await stack.stop(false);
  return result;
}

/** `Tinfra.up`: the stack lives until `stop()`; a SIGINT or SIGTERM stops it and then lets the process die as it would have. */
export async function upStack<B extends Bindings>(
  create: () => ReturnType<typeof onDemand>,
  options: StackOptions,
): Promise<StackHandle<B>> {
  let stack: Stack<B> | undefined;
  let early: NodeJS.Signals | undefined;
  try {
    stack = await open<B>(create, options, (signal) => {
      // Before `open` returns it tears down by itself on the rejected race; raise afterwards.
      if (!stack) early = signal;
      else void stack.stop(true).finally(() => raise(signal));
    });
  } catch (error) {
    raise(early);
    throw error;
  }
  const opened = stack;
  // Nobody is waiting on an open stack: it releases itself, and `stop` reports the death.
  const unwatch = opened.onDeath(() => void opened.stop(true).catch(noop));
  const stop = () => {
    unwatch();
    return opened.stop(false);
  };
  return { use: opened.use, stop, [Symbol.asyncDispose]: stop };
}
