import { ok } from 'node:assert/strict';

function deferred() {
  const settle: { resolve?: () => void } = {};
  const promise = new Promise<void>((done) => {
    settle.resolve = done;
  });
  return { promise, resolve: () => settle.resolve?.() };
}

/** A point a test can wait for something to reach, and release it from. */
export function gate() {
  const entered = deferred();
  const released = deferred();
  return {
    entered: entered.promise,
    release: released.resolve,
    pass() {
      entered.resolve();
      return released.promise;
    },
  };
}

/** A schema that accepts every value and stops at its `stops`-th validation until released. */
export function gatedSchema(stops: number) {
  const stop = gate();
  const seen = { calls: 0 };
  const schema = {
    '~standard': {
      version: 1 as const,
      vendor: 'test',
      async validate(value: unknown) {
        seen.calls += 1;
        if (seen.calls === stops) await stop.pass();
        return { value };
      },
    },
  };
  return { schema, seen, stop };
}

/** Lets everything already queued run. */
export const drain = () => new Promise((resolve) => setImmediate(resolve));

/** Calls an operation of a client the way untyped code would. */
export function misuse(client: object, operation: string, ...args: unknown[]): unknown {
  const member: unknown = Reflect.get(client, operation);
  ok(typeof member === 'function', `The client has no ${operation}`);
  return Reflect.apply(member, client, args);
}
