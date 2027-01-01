// A test runner written against the installed package only: it runs the tests of a file, in the
// order declared, once the process has nothing else to do.
const handed = process.env.OWN_RUNNER_CONNECTION;
delete process.env.OWN_RUNNER_CONNECTION;

/** @type {(() => unknown)[]} */
const tests = [];
/** @type {(() => unknown)[]} */
const hooks = [];
/** @type {(name: string, options: object, fn: () => unknown) => void} */
const declare = (_name, _options, fn) => void tests.push(fn);

async function attempt(work) {
  try {
    await work();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}

process.once('beforeExit', async () => {
  for (const work of [...tests, ...hooks]) await attempt(work);
});

export const ownRunner = {
  test: Object.assign(declare, { skip: () => {}, only: declare }),
  /** @param {() => unknown} fn */
  afterAll: (fn) => void hooks.push(fn),
  connection: () => handed,
};
