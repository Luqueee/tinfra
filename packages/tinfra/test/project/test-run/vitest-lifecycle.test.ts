import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';
import { runTinfra } from '../../../src/project/test-run/command';
import { vitestRequire } from '../../../src/project/test-run/launchers/vitest/launch';

async function waitForFile(file: string) {
  const deadline = Date.now() + 10_000;
  while (!existsSync(file)) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${file}`);
    await new Promise((done) => setTimeout(done, 10));
  }
}

/** A file whose one test asks the host for `db` and then runs `body`. */
const asking = (body: string) => `
  import { tinfra } from 'tinfra';
  import { external } from 'tinfra/resources';
  import { vitest } from 'tinfra/vitest';
  const test = tinfra.bind('db', external({ url: 'unused' })).test(vitest);
  test('asks', { needs: ['db'], timeout: 10000 }, async () => { ${body} });
`;

it('waits for the active Vitest run before releasing resources', async () => {
  const cwd = await mkdtemp(resolve('.tinfra-vitest-lifecycle-'));
  const started = join(cwd, 'started');
  let workerAliveAtRelease = false;
  const controller = new AbortController();
  const reason = new Error('test cancellation');
  const previousExitCode = process.exitCode;
  let result: Promise<unknown> | undefined;
  const project = tinfra.bind('db', {
    kind: 'probe',
    config: {},
    inputs: {},
    provider: {
      kind: 'probe',
      ownership: 'owned',
      outputs: ['url'],
      acquire: async () => ({
        outputs: { url: 'db' },
        ready: async () => {},
        release: async () => {
          const workerPid = Number(await readFile(started, 'utf8'));
          if (workerPid === process.pid) throw new Error('Expected Vitest to use a fork');
          try {
            process.kill(workerPid, 0);
            workerAliveAtRelease = true;
          } catch (error) {
            if (!(error instanceof Error) || !('code' in error) || error.code !== 'ESRCH')
              throw error;
          }
        },
      }),
    },
  });
  try {
    await writeFile(
      join(cwd, 'active.test.mjs'),
      `
      import { writeFileSync } from 'node:fs';
      ${asking(`writeFileSync(${JSON.stringify(started)}, String(process.pid));
        await new Promise(() => setInterval(() => {}, 1000));`)}
    `,
    );
    const running = runTinfra(project, {
      cwd,
      runner: 'vitest',
      files: ['active.test.mjs'],
      only: ['db'],
      signal: controller.signal,
      outputRoot: join(cwd, '.tinfra'),
    });
    result = running.then(
      () => undefined,
      (error: unknown) => error,
    );
    await waitForFile(started);
    controller.abort(reason);
    expect(await result).toBe(reason);
    expect(workerAliveAtRelease).toBe(false);
    expect(process.exitCode).toBe(previousExitCode);
  } finally {
    controller.abort(reason);
    await result;
    await rm(cwd, { recursive: true, force: true });
  }
}, 20_000);

it('propagates cancellation while acquiring resources', async () => {
  let markStarted!: () => void;
  const started = new Promise<void>((fulfill) => {
    markStarted = fulfill;
  });
  const controller = new AbortController();
  let acquisitionAborted = false;
  const project = tinfra.bind('db', {
    kind: 'probe',
    config: {},
    inputs: {},
    provider: {
      kind: 'probe',
      ownership: 'owned',
      outputs: ['url'],
      acquire: async (_config, _inputs, { signal }) => {
        markStarted();
        return new Promise<never>((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              acquisitionAborted = true;
              reject(signal.reason);
            },
            { once: true },
          );
        });
      },
    },
  });
  const cwd = await mkdtemp(resolve('.tinfra-vitest-lifecycle-'));
  try {
    await writeFile(join(cwd, 'waiting.test.mjs'), asking(''));
    const result = runTinfra(project, {
      cwd,
      runner: 'vitest',
      files: ['waiting.test.mjs'],
      only: ['db'],
      signal: controller.signal,
      outputRoot: join(cwd, '.tinfra'),
    }).then(
      () => undefined,
      (error: unknown) => error,
    );
    await started;
    controller.abort(new Error('cancel acquisition'));
    expect(await result).toBeDefined();
    expect(acquisitionAborted).toBe(true);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}, 20_000);

it('preserves both runner and host cleanup failures', async () => {
  const cwd = await mkdtemp(resolve('.tinfra-vitest-lifecycle-'));
  const previousExitCode = process.exitCode;
  const project = tinfra.bind('db', {
    kind: 'probe',
    config: {},
    inputs: {},
    provider: {
      kind: 'probe',
      ownership: 'owned',
      outputs: ['url'],
      acquire: async () => ({
        outputs: { url: 'db' },
        ready: async () => {},
        release: async () => {
          throw new Error('host cleanup failed');
        },
      }),
    },
  });
  try {
    await writeFile(join(cwd, 'failed.test.mjs'), asking("throw new Error('test failed');"));
    const result = await runTinfra(project, {
      cwd,
      runner: 'vitest',
      files: ['failed.test.mjs'],
      only: ['db'],
      signal: new AbortController().signal,
      outputRoot: join(cwd, '.tinfra'),
    }).catch((error: unknown) => error);
    if (!(result instanceof AggregateError)) throw new Error('Expected both failures');
    expect(result.errors[0]).toEqual(
      expect.objectContaining({ message: 'Vitest test run failed' }),
    );
    const cleanup: unknown = result.errors[1];
    if (!(cleanup instanceof Error) || !(cleanup.cause instanceof Error))
      throw new Error('Expected the resource cleanup cause');
    expect(cleanup.cause.message).toBe('host cleanup failed');
    expect(process.exitCode).toBe(previousExitCode);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}, 20_000);

it('applies the vitest.config of the project, so its include keeps other test files out', async () => {
  const cwd = await mkdtemp(resolve('.tinfra-vitest-config-'));
  try {
    await mkdir(join(cwd, 'mine'));
    await mkdir(join(cwd, 'nested'));
    await writeFile(
      join(cwd, 'vitest.config.mjs'),
      "export default { test: { include: ['mine/**/*.test.mjs'] } };",
    );
    const test = (marker: string) => `
      import { it } from 'vitest';
      import { writeFileSync } from 'node:fs';
      it('ran', () => writeFileSync(${JSON.stringify(join(cwd, marker))}, 'x'));
    `;
    await writeFile(join(cwd, 'mine/a.test.mjs'), test('mine-ran'));
    await writeFile(join(cwd, 'nested/b.test.mjs'), test('nested-ran'));
    const project = tinfra.bind('db', {
      kind: 'probe',
      config: {},
      inputs: {},
      provider: {
        kind: 'probe',
        ownership: 'owned',
        outputs: ['url'],
        acquire: async () => ({
          outputs: { url: 'db' },
          ready: async () => {},
          release: async () => {},
        }),
      },
    });
    await runTinfra(project, {
      cwd,
      runner: 'vitest',
      files: [],
      only: ['db'],
      signal: new AbortController().signal,
      outputRoot: join(cwd, '.tinfra'),
    });
    expect(existsSync(join(cwd, 'mine-ran'))).toBe(true);
    expect(existsSync(join(cwd, 'nested-ran'))).toBe(false);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

function expectProject(events: string[]) {
  return tinfra.bind(
    'sim',
    {
      kind: 'probe',
      config: {},
      inputs: {},
      provider: {
        kind: 'probe',
        ownership: 'owned',
        outputs: ['url'],
        acquire: async () => ({
          outputs: { url: 'sim' },
          ready: async () => {},
          release: async () => void events.push('release'),
        }),
      },
    },
    {
      expect: {
        used: async () => {
          events.push('check');
          return false;
        },
        reason: 'nothing reached it',
      },
    },
  );
}

/** Runs one test with the body `body`, which asks the host for `sim`: only that makes it checked. */
async function runExpect(body: string, events: string[]) {
  const cwd = await mkdtemp(resolve('.tinfra-expect-used-'));
  const previousExitCode = process.exitCode;
  try {
    await writeFile(
      join(cwd, 'a.test.mjs'),
      `import { tinfra } from 'tinfra';
       import { vitest } from 'tinfra/vitest';
       const test = tinfra.bind('sim', { kind: 'probe', config: {}, inputs: {},
         provider: { kind: 'probe', ownership: 'owned', outputs: ['url'] } }).test(vitest);
       test('one', { needs: ['sim'] }, () => { ${body} });`,
    );
    return await runTinfra(expectProject(events), {
      cwd,
      runner: 'vitest',
      files: ['a.test.mjs'],
      only: ['sim'],
      signal: new AbortController().signal,
      outputRoot: join(cwd, '.tinfra'),
    }).catch((error: unknown) => error);
  } finally {
    process.exitCode = previousExitCode;
    await rm(cwd, { recursive: true, force: true });
  }
}

it('fails a passing run whose expected binding was not used, before releasing it', async () => {
  const events: string[] = [];
  const result = await runExpect('', events);
  expect(result).toEqual(
    expect.objectContaining({
      code: 'expectation_failed',
      message:
        'Binding "sim" was expected to be used during the session, but it was not: nothing reached it',
    }),
  );
  expect(events).toEqual(['check', 'release']);
}, 20_000);

it('reports the failed test and does not check an expectation after it', async () => {
  const events: string[] = [];
  const result = await runExpect("throw new Error('test failed');", events);
  expect(result).toEqual(expect.objectContaining({ message: 'Vitest test run failed' }));
  expect(result).not.toBeInstanceOf(AggregateError);
  expect(events).toEqual(['release']);
}, 20_000);

const probe = `{
  kind: 'probe', config: {}, inputs: {},
  provider: { kind: 'probe', ownership: 'owned', outputs: ['url'], acquire: WORKER_ACQUIRE },
}`;

it('checks expect once in the host, never in the Vitest workers that attach to its outputs', async () => {
  const cwd = await mkdtemp(resolve('.tinfra-expect-workers-'));
  const previousExitCode = process.exitCode;
  const events: string[] = [];
  try {
    const record = (file: string) => `appendFileSync(${JSON.stringify(join(cwd, file))}, 'x\\n')`;
    // Workers load the published entry points and declare the same binding with their own `used`.
    await writeFile(
      join(cwd, 'project.mjs'),
      `import { appendFileSync } from 'node:fs';
import { tinfra } from 'tinfra';
       export default tinfra.bind('sim', ${probe.replace('WORKER_ACQUIRE', `async () => { ${record('worker-acquired')}; throw new Error('a worker must not acquire'); }`)},
         { expect: { used: async () => { ${record('worker-checked')}; return true; } } });`,
    );
    await writeFile(
      join(cwd, 'test.mjs'),
      `import { vitest } from 'tinfra/vitest';
       import project from './project.mjs';
       export const test = project.test(vitest);`,
    );
    for (const name of ['a', 'b', 'c'])
      await writeFile(
        join(cwd, `${name}.test.mjs`),
        `import { appendFileSync } from 'node:fs';
import { test } from './test.mjs';
         test('uses sim', { needs: ['sim'] }, ({ sim }) => { ${record('uses')}; if (sim.url !== 'host-url') throw new Error(sim.url); });`,
      );
    const host = tinfra.bind(
      'sim',
      {
        kind: 'probe',
        config: {},
        inputs: {},
        provider: {
          kind: 'probe',
          ownership: 'owned',
          outputs: ['url'],
          acquire: async () => ({
            outputs: { url: 'host-url' },
            ready: async () => {},
            release: async () => void events.push('release'),
          }),
        },
      },
      {
        expect: {
          used: async (outputs) => {
            events.push(`check ${outputs['url']}`);
            return true;
          },
        },
      },
    );
    await runTinfra(host, {
      cwd,
      runner: 'vitest',
      files: [],
      only: ['sim'],
      signal: new AbortController().signal,
      outputRoot: join(cwd, '.tinfra'),
    });
    expect((await readFile(join(cwd, 'uses'), 'utf8')).trim().split('\n')).toHaveLength(3);
    expect(events).toEqual(['check host-url', 'release']);
    expect(existsSync(join(cwd, 'worker-checked'))).toBe(false);
    expect(existsSync(join(cwd, 'worker-acquired'))).toBe(false);
  } finally {
    process.exitCode = previousExitCode;
    await rm(cwd, { recursive: true, force: true });
  }
}, 60_000);

it("uses the project's Vitest, and the one beside Tinfra when the project has none", async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'tinfra-vitest-require-'));
  try {
    const own = createRequire(import.meta.url).resolve('vitest/node');
    expect(vitestRequire(cwd).resolve('vitest/node')).toBe(own);
    const vitest = join(cwd, 'node_modules', 'vitest');
    await mkdir(vitest, { recursive: true });
    const manifest = { name: 'vitest', exports: { './node': { default: './node.js' } } };
    await writeFile(join(vitest, 'package.json'), JSON.stringify(manifest));
    await writeFile(join(vitest, 'node.js'), '');
    const found = await realpath(vitestRequire(cwd).resolve('vitest/node'));
    expect(found).toBe(await realpath(join(vitest, 'node.js')));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
