import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Effect } from 'effect';
import type { RunnerConformanceCheck, RunnerConformanceOptions } from '../../types';
import { writeSuite } from './files';

const limitMs = 60_000;

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const promise = <A>(run: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (error) => error });

/** Starts the run host of the suite and answers its connection; ends it with the scope. */
const hosting = (cwd: string) =>
  Effect.gen(function* () {
    const host = yield* Effect.acquireRelease(
      Effect.sync(() => {
        const child = spawn(process.execPath, ['host.mjs'], { cwd, stdio: 'pipe' });
        const errors: string[] = [];
        child.stderr.on('data', (chunk: Buffer) => errors.push(chunk.toString()));
        const closed = new Promise<void>((done) => child.once('close', () => done()));
        return { child, errors, closed };
      }),
      ({ child, closed }) =>
        Effect.promise(() => closed).pipe(
          Effect.timeoutOrElse({
            duration: limitMs,
            orElse: () => Effect.sync(() => void child.kill('SIGKILL')),
          }),
          (wait) =>
            Effect.andThen(
              Effect.sync(() => void child.stdin.end()),
              wait,
            ),
        ),
    );
    return yield* promise(async () => {
      const lines = createInterface({ input: host.child.stdout });
      const line = await lines[Symbol.asyncIterator]().next();
      if (line.done) throw new Error(`The host of the suite ended: ${host.errors.join('')}`);
      return line.value;
    }).pipe(Effect.timeout(limitMs));
  });

/** Writes test files inside the project, so that they resolve `tinfra`, and removes them. */
const suiteOf = (options: RunnerConformanceOptions, bodies: readonly string[]) =>
  Effect.gen(function* () {
    const cwd = yield* Effect.acquireRelease(
      promise(() => mkdtemp(join(process.cwd(), '.tinfra-conformance-'))),
      (made) => Effect.promise(() => rm(made, { recursive: true, force: true })),
    );
    const files = yield* promise(() => writeSuite(cwd, options.adapter, bodies));
    const run = (connection?: string) =>
      promise((signal) =>
        options.run({ cwd, files, signal, ...(connection === undefined ? {} : { connection }) }),
      ).pipe(Effect.timeout(limitMs));
    /** The lines that start with `word`, without it. */
    const marked = (word: string) =>
      promise(() => readFile(join(cwd, 'log'), 'utf8')).pipe(
        Effect.map((log) =>
          log
            .split('\n')
            .filter((line) => line.split(' ')[0] === word)
            .map((line) => line.slice(word.length + 1)),
        ),
      );
    return { cwd, run, marked };
  });

const releasing = `
const step = ({ own }) => {
  mark('ran', own.id);
  mark('connection', typeof adapter.connection());
};
test('first', step);
test('second', step);
test.skip('skipped', ({ own }) => mark('skipped', own.id));
`;

const owning = (options: RunnerConformanceOptions) =>
  Effect.gen(function* () {
    const suite = yield* suiteOf(options, [releasing, releasing]);
    assert(yield* suite.run(), 'Two passing files were reported as failed');
    const built = yield* suite.marked('built');
    const ran = yield* suite.marked('ran');
    const released = yield* suite.marked('released');
    assert(new Set(built).size === 2, 'Each file needs a scope of its own');
    for (const id of built)
      assert(
        ran.filter((seen) => seen === id).length === 2,
        'Both tests of a file must run once, with the values of that file',
      );
    assert(
      released.length === 2 && built.every((id) => released.includes(id)),
      '`afterAll` must release what a file opened, once',
    );
    assert((yield* suite.marked('skipped')).length === 0, '`test.skip` ran its body');
    const connections = yield* suite.marked('connection');
    assert(
      connections.every((type) => type === 'undefined'),
      '`connection` must return undefined outside a run with a host',
    );
  });

const failing = (options: RunnerConformanceOptions, body: string, message: string) =>
  Effect.gen(function* () {
    const suite = yield* suiteOf(options, [body]);
    const passed = yield* suite.run();
    assert((yield* suite.marked('ran')).length === 1, 'The test did not run');
    assert(!passed, message);
  });

const asking = `
test('asks the shared service', async ({ shared, own }) => {
  mark('shared', await (await fetch(shared.url)).text(), own.id);
  mark('connection', typeof adapter.connection());
});
`;

const sharing = (options: RunnerConformanceOptions) =>
  Effect.gen(function* () {
    const suite = yield* suiteOf(options, [asking, asking]);
    const connection = yield* hosting(suite.cwd);
    assert(yield* suite.run(connection), 'Two passing files were reported as failed');
    const connections = yield* suite.marked('connection');
    assert(
      connections.length === 2 && connections.every((type) => type === 'string'),
      '`connection` must return what the run handed over',
    );
    const asked = (yield* suite.marked('shared')).map((line) => line.split(' '));
    assert((yield* suite.marked('started')).length === 1, 'The files did not share one service');
    assert(new Set(asked.map(([pid]) => pid)).size === 1, 'The files did not share one service');
    assert(new Set(asked.map(([, id]) => id)).size === 2, 'The files shared their own values');
  });

const checks = {
  'runs each file in a scope of its own and releases it after its last test': owning,
  'fails the run when a test fails': (options: RunnerConformanceOptions) =>
    failing(
      options,
      "test('fails', ({ own }) => {\n  mark('ran', own.id);\n  throw new Error('on purpose');\n});\n",
      'A failing test was reported as passed',
    ),
  'fails the run when a release fails': (options: RunnerConformanceOptions) =>
    failing(
      options,
      "test('passes', ({ stuck }) => mark('ran', typeof stuck));\n",
      'A release that failed was reported as passed',
    ),
  'attaches the files of a run to its host, which they share': sharing,
};

export function runRunnerConformance(
  options: RunnerConformanceOptions,
): readonly RunnerConformanceCheck[] {
  return Object.entries(checks).map(([name, check]) => ({
    name,
    run: () => Effect.runPromise(Effect.scoped(check(options))),
  }));
}
