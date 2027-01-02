// Vitest changes process.exitCode on failed runs; isolate it from programmatic callers.
export const vitestWorker = `
let runner;
let cancellation;
let cancelled = false;
let answer;
// Every Vite server of the run: the root one, and one per project of \`test.projects\`.
const aliasesOf = (runner) => [runner.vite, ...runner.projects.map((project) => project.vite)]
  .flatMap(({ config }) => config.resolve.alias.map(({ find, replacement }) => (
    { name: String(find), target: replacement, file: config.configFile || config.root + '/vite' })));
// Sets the limit only where the project set none. It cannot reach the projects of \`test.projects\`,
// so a config that has them keeps the limit of Vitest.
const defaultTimeout = (testTimeout) => ({
  name: 'tinfra:test-timeout',
  config: {
    order: 'post',
    handler(config) {
      if (!config.test?.projects) (config.test ??= {}).testTimeout ??= testTimeout;
    },
  },
});
function describe(error) {
  try {
    const text = error ? String(error.message ?? error) : 'Vitest threw ' + (error === '' ? "''" : String(error));
    if (Buffer.byteLength(text) <= 65536) return text;
    const suffix = ' (truncated)';
    // Fills the bytes that are left without splitting a character.
    const { read } = new TextEncoder().encodeInto(text, new Uint8Array(65536 - suffix.length));
    return text.slice(0, read) + suffix;
  } catch {
    return 'Vitest threw a value that cannot be shown';
  }
}
process.on('message', async (message) => {
  if (message.cancel) {
    cancelled = true;
    answer?.(false);
    if (runner) {
      cancellation ??= runner.cancelCurrentRun('keyboard-input');
      void cancellation.catch(() => {});
    }
    return;
  }
  if ('proceed' in message) return answer?.(message.proceed);
  // An array, because a thrown value can be falsy.
  const failures = [];
  // 2 until Vitest is ready, 1 while tests run, 3 when it cannot shut down.
  let exit = 2;
  try {
    const { createVitest } = await import(message.vitest);
    runner = await createVitest('test', {
      root: message.cwd, run: true, config: message.config,
      provide: { tinfraConnection: message.connection },
      env: { TINFRA_OUTPUT_ROOT: message.outputRoot, TINFRA_OUTPUT_PROJECT: message.cwd },
    }, { plugins: [defaultTimeout(message.testTimeout)] });
    const proceed = !message.checkAliases || await new Promise((done) => {
      answer = done;
      process.send({ run: message.run, tinfraAliases: aliasesOf(runner) });
    });
    if (proceed && !cancelled) {
      exit = 1;
      const result = await runner.start(message.filters);
      if (result.unhandledErrors.length || result.testModules.some((module) => module.state() === 'failed'))
        throw new Error('Vitest test run failed');
    }
  } catch (error) {
    failures.push(error);
    // Vitest prints its own test failures; what fails before or around them only reaches us.
    if (error?.message !== 'Vitest test run failed') console.error(error);
  }
  for (const cleanup of [() => cancellation, () => runner?.close()]) {
    try {
      await cleanup();
    } catch (error) {
      failures.push(error);
      exit = 3;
    }
  }
  // Disconnecting before the message is delivered loses a large one.
  process.send?.({ run: message.run, tinfraOutcome: failures.map(describe), tinfraExit: exit }, () => {
    if (process.connected) process.disconnect();
  });
});
`;
