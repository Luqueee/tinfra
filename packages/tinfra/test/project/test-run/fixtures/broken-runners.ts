// `node:test` adapters with one defect each, which `conformance.runner` has to reject.
import type { TestOptions } from 'node:test';
import type { Runner, RunnerTest } from 'tinfra/adapters';
import { nodeTest } from 'tinfra/node-test';

const { test } = nodeTest;
const afterAll: Runner['afterAll'] = (fn, timeoutMs) => nodeTest.afterAll(fn, timeoutMs);
const connection = () => nodeTest.connection();

const quietly = async (work: () => unknown) => {
  try {
    await work();
  } catch {
    // The defect: the runner never hears of the failure.
  }
};

const swallowing: RunnerTest<TestOptions> = (name, options, fn) =>
  test(name, options, (context) => quietly(() => fn(context)));

export const ignoresConnection: Runner<TestOptions> = {
  test,
  afterAll,
  connection: () => undefined,
};

export const neverReleases: Runner<TestOptions> = { test, afterAll: () => undefined, connection };

export const swallowsReleaseFailure: Runner<TestOptions> = {
  test,
  afterAll: (fn, timeoutMs) => afterAll(() => quietly(fn), timeoutMs),
  connection,
};

export const swallowsTestFailure: Runner<TestOptions> = {
  test: Object.assign(swallowing, { skip: test.skip, only: test.only }),
  afterAll,
  connection,
};

export const runsSkipped: Runner<TestOptions> = {
  test: Object.assign((...args: Parameters<RunnerTest<TestOptions>>) => test(...args), {
    skip: test,
    only: test.only,
  }),
  afterAll,
  connection,
};
