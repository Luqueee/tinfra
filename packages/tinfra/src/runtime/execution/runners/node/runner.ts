import { after, test } from 'node:test';
import type { TestOptions } from 'node:test';
import type { Runner } from '../../../environment/types';
import { readConnection } from '../connection';

type Body = (context?: { readonly signal?: AbortSignal }) => unknown;

/** Tests and `afterAll` hooks that have not finished. */
let running = 0;
let releaseFailed = false;

/** Ends the process, unless a suite that runs later is still at work: that one calls this again. */
const end = () => {
  if (running === 0) process.exit(1);
};

/** `node --test` waits for what a hung release left open, so a failed one ends the process itself. */
async function tracked(work: () => unknown): Promise<void> {
  running += 1;
  try {
    await work();
  } finally {
    running -= 1;
    // Unreferenced: a process with nothing left open ends on its own, with the failure reported.
    if (releaseFailed) setTimeout(end, 500).unref();
  }
}

/** `node:test` wants a body that returns nothing; ours may return anything. */
const awaited = (fn: Body) => (context?: { readonly signal?: AbortSignal }) =>
  tracked(() => fn(context));

const released = (fn: () => unknown) => () =>
  tracked(async () => {
    try {
      await fn();
    } catch (error) {
      releaseFailed = true;
      throw error;
    }
  });

/**
 * `node:test` as a Tinfra {@link Runner}: pass it to `Tinfra.test`.
 *
 * Run the files with `tinfra test --runner=node:test`: it serves the resources of the run and starts
 * `node --test`, handing every file the connection of that host, which each file asks for what it
 * needs. The options of `node:test` (`timeout`, `concurrency`...) go in the options of each test
 * next to `needs`.
 *
 * @remarks The first test of a file opens its scopes, so it also pays for building the `session` and
 * `suite` values. Needs the default process isolation of `node --test`, one process per file, so each
 * file has its own scopes. Imports and runs TypeScript files natively on Node 24 or later.
 * @example
 * ```ts
 * // users.test.ts
 * import assert from 'node:assert/strict';
 * import { nodeTest } from 'tinfra/node-test';
 * import t from './tinfra.config.ts';
 *
 * const test = t.test(nodeTest);
 * test('creates a user', async ({ api }) => {
 *   assert.equal((await fetch(`${api.url}/users`, { method: 'POST' })).status, 201);
 * });
 * ```
 */
export const nodeTest: Runner<TestOptions> = {
  test: Object.assign(
    (name: string, options: TestOptions, fn: Body) => test(name, options, awaited(fn)),
    {
      skip: (name: string, options: TestOptions, fn: Body) => test.skip(name, options, awaited(fn)),
      only: (name: string, options: TestOptions, fn: Body) => test.only(name, options, awaited(fn)),
    },
  ),
  afterAll: (fn, timeoutMs) => after(released(fn), timeoutMs ? { timeout: timeoutMs } : {}),
  connection: readConnection,
};
