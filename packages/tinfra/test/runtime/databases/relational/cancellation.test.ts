import { describe, expect, it } from 'vitest';
import { session } from '../../../../src/runtime/databases/relational/open';
import type { SqlDriver } from '../../../../src/runtime/databases/relational/sql';
import { relationalClient } from '../../../../src/runtime/databases/relational/tables';
import { drain, gate, gatedSchema } from '../support';
import { memoryDriver } from './memory-driver';

interface Replaced {
  readonly connecting?: () => void | Promise<void>;
  readonly sql?: () => Promise<unknown[]>;
  readonly close?: () => Promise<void>;
}

/**
 * The memory driver with a statement that gives two rows; a test replaces what it is about. Its
 * connector ignores the signal: what it opens, the client has to close.
 */
function driver({ connecting, sql, close }: Replaced = {}) {
  const memory = memoryDriver({}, {});
  const replaced: SqlDriver<'named'> = {
    sqlRows: 'named',
    async connect(outputs, options) {
      await connecting?.();
      const { signal } = new AbortController();
      const connection = await memory.driver.connect(outputs, { ...options, signal });
      return {
        ...connection,
        sql: sql ?? (async () => [{ n: 1 }, { n: 2 }]),
        ...(close ? { [Symbol.asyncDispose]: close } : {}),
      };
    },
  };
  return { driver: replaced, log: memory.log };
}

/** Aborts the controller `depth` microtasks from now. */
function abortAfter(controller: AbortController, depth: number): void {
  if (depth === 0) controller.abort(new Error('stop'));
  else queueMicrotask(() => abortAfter(controller, depth - 1));
}

/**
 * Cancels at every microtask around a delivery. A success that arrives with the signal fired is only
 * possible in the one step between resolving a promise and resuming whoever awaits it.
 *
 * @param prepare - Gives the call to watch. It is not `async` about it: that would add steps.
 */
async function sweep(
  prepare: (controller: AbortController, depth: number) => Promise<() => Promise<unknown>>,
) {
  const seen = { late: 0, early: 0 };
  for (let depth = 0; depth < 40; depth += 1) {
    const controller = new AbortController();
    const call = await prepare(controller, depth);
    await call().then(
      () => (controller.signal.aborted ? (seen.late += 1) : (seen.early += 1)),
      (error: unknown) => expect(error).toBe(controller.signal.reason),
    );
  }
  return seen;
}

describe('cancellation against a delivery', () => {
  it('hands over no client that cancellation has already closed', async () => {
    const unclosed: number[] = [];
    const seen = await sweep(async (controller, depth) => {
      const fake = driver({ connecting: () => abortAfter(controller, depth) });
      return () =>
        session(fake.driver, {}, controller.signal).catch((error: unknown) => {
          if (fake.log.closes !== 1) unclosed.push(depth);
          throw error;
        });
    });
    expect(unclosed).toEqual([]);
    // The `catch` above is one more step for the success to travel.
    expect(seen.late).toBeLessThanOrEqual(2);
    expect(seen.early).toBeGreaterThan(0);
  });

  it.each(['statement', 'validation'])(
    'gives no success to a %s that completes once cancellation has won',
    async (what) => {
      const seen = await sweep(async (controller, depth) => {
        const complete = (at: string) => {
          if (at === what) abortAfter(controller, depth);
        };
        const fake = driver({
          sql: async () => {
            complete('statement');
            return [{ n: 1 }];
          },
        });
        const validate = (value: unknown) => {
          complete('validation');
          return { value };
        };
        const db = await relationalClient(fake.driver, {}, { signal: controller.signal });
        return () => db.sql({ '~standard': { version: 1, vendor: 'test', validate } })`SELECT n`;
      });
      expect(seen.late).toBeLessThanOrEqual(1);
      expect(seen.early).toBeGreaterThan(0);
    },
  );

  it('closes once what a connector gives after ignoring the signal, and keeps the reason', async () => {
    const connecting = gate();
    let closes = 0;
    const fake = driver({
      connecting: () => connecting.pass(),
      close: async () => {
        closes += 1;
        throw new Error('the close failed');
      },
    });
    const controller = new AbortController();
    const reason = new Error('stop');
    const opening = session(fake.driver, {}, controller.signal);
    const rejected = expect(opening).rejects.toBe(reason);
    await connecting.entered;
    controller.abort(reason);
    await drain();
    expect(closes).toBe(0);
    connecting.release();
    await rejected;
    expect(closes).toBe(1);
  });
});

describe('the lifecycle of a client', () => {
  it.each(['cancellation', 'disposal'])(
    'rejects on %s while a row validator has not answered, and validates no further row',
    async (how) => {
      const controller = new AbortController();
      const fake = driver();
      const db = await relationalClient(fake.driver, {}, { signal: controller.signal });
      const gated = gatedSchema(1);
      const pending = db.sql(gated.schema)`SELECT n`;
      await gated.stop.entered;
      if (how === 'cancellation') controller.abort(new Error('stop'));
      else void db[Symbol.asyncDispose]();
      await expect(pending).rejects.toThrow(
        how === 'cancellation' ? 'stop' : 'The database client is closed',
      );
      gated.stop.release();
      await drain();
      expect(gated.seen.calls).toBe(1);
      expect(fake.log.closes).toBe(1);
    },
  );

  it('makes every disposal wait for the one close, and reports its failure once', async () => {
    const closing = gate();
    let closes = 0;
    const fake = driver({
      close: async () => {
        closes += 1;
        await closing.pass();
        throw new Error('the close failed');
      },
    });
    const db = await relationalClient(fake.driver, {}, { signal: new AbortController().signal });
    const first = db[Symbol.asyncDispose]();
    let waiting = true;
    const second = db[Symbol.asyncDispose]().then(() => {
      waiting = false;
    });
    const failed = expect(first).rejects.toThrow('the close failed');
    await closing.entered;
    await drain();
    expect(waiting).toBe(true);
    closing.release();
    await failed;
    await second;
    await db[Symbol.asyncDispose]();
    expect(closes).toBe(1);
  });
});
