import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runMigration } from '../../../src/runtime/databases';
import { stopGroup } from '../../../src/runtime/databases/command';
import { listedFailures } from '../../../src/runtime/errors';

const url = 'postgres://app:p%40ss@127.0.0.1:5433/shop';
const source = fileURLToPath(
  new URL('../../../src/runtime/databases/migration.ts', import.meta.url),
);
let dir = '';
let file = '';

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'tinfra-migration-')));
  file = join(dir, 'out');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

const node = (script: string) => [process.execPath, '-e', script];
const options = () => ({ signal: new AbortController().signal, cleanupTimeoutMs: 5000 });
const write = (value: string) =>
  `require('node:fs').writeFileSync(${JSON.stringify(file)}, ${value})`;
const failure = (run: Promise<void>) =>
  run.then(
    () => expect.unreachable('the migration succeeded'),
    (error: unknown) => error,
  );

function alive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

/** Ends what a test left running; no process id is not a process. */
function end(pid: number | undefined): void {
  if (pid !== undefined && alive(pid)) process.kill(pid, 'SIGKILL');
}

/** The process id of a command that writes it and then stays up. */
async function started(): Promise<number> {
  let pid = '';
  while (pid === '') {
    await sleep(10);
    if (existsSync(file)) pid = await readFile(file, 'utf8');
  }
  return Number(pid);
}

it('runs in the given directory with the database and the environment of this process', async () => {
  const script = write(`JSON.stringify({ cwd: process.cwd(), env: process.env })`);
  await runMigration(node(script), url, { ...options(), cwd: dir });
  const ran: unknown = JSON.parse(await readFile(file, 'utf8'));
  expect(ran).toMatchObject({
    cwd: dir,
    env: {
      PATH: process.env['PATH'],
      DATABASE_URL: url,
      DATABASE_PASSWORD: 'p@ss',
      DATABASE_NAME: 'shop',
      PGHOST: '127.0.0.1',
      PGPORT: '5433',
      PGDATABASE: 'shop',
    },
  });
});

it('reports the exit code as migration_failed', async () => {
  await expect(runMigration(node('process.exit(3)'), url, options())).rejects.toMatchObject({
    code: 'migration_failed',
    message: 'Migration command exited with code 3',
  });
});

it.each([
  ['is missing', ['./hunter2-migrator', '--token=hunter2'], 'ENOENT'],
  ['cannot be spawned', ['node', 'hunter2\0'], 'ERR_INVALID_ARG_VALUE'],
])('keeps the cause and no secret when the program %s', async (_, command, code) => {
  const error = await failure(runMigration(command, url, options()));
  expect(error).toMatchObject({
    code: 'migration_failed',
    message: `The migration command could not start (${code})`,
    cause: { code },
  });
  expect(inspect(error, { depth: 5 })).not.toMatch(/hunter2|p%40ss|p@ss/);
});

it.each([
  ['stops when asked', '', 30_000],
  ['ignores being asked', `process.on('SIGTERM', () => {});`, 200],
])('ends a command that %s before it rejects with the abort reason', async (_, setup, grace) => {
  const abort = new AbortController();
  const reason = new Error('deadline');
  const script = `${setup}${write('String(process.pid)')};setInterval(() => {}, 1000)`;
  const run = failure(
    runMigration(node(script), url, { signal: abort.signal, cleanupTimeoutMs: grace }),
  );
  const pid = await started();
  abort.abort(reason);
  expect(await run).toBe(reason);
  expect(() => process.kill(pid, 0)).toThrow();
});

/** A wrapper, as `npm run` is, whose child does the work and writes its process id. */
function wrapped(setup: string): string[] {
  const work = `${setup}${write('String(process.pid)')};setInterval(() => {}, 1000)`;
  return node(
    `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(work)}], { stdio: 'inherit' });setInterval(() => {}, 1000)`,
  );
}

it.each([
  ['stops when asked', '', 30_000],
  ['ignores being asked', `process.on('SIGTERM', () => {});`, 200],
])('leaves nothing a wrapper started running, also when it %s', async (_, setup, grace) => {
  const abort = new AbortController();
  const run = failure(
    runMigration(wrapped(setup), url, { signal: abort.signal, cleanupTimeoutMs: grace }),
  );
  const pid = await started();
  abort.abort();
  await run;
  expect(() => process.kill(pid, 0)).toThrow();
});

// A real signal, sent to a process of its own that runs the migration: never to the test runner.
it('passes an interrupt on to what the command started, and then ends by it', async () => {
  const owner = spawn(
    process.execPath,
    [
      '-e',
      `require(${JSON.stringify(source)}).runMigration(${JSON.stringify(wrapped(''))}, ${JSON.stringify(url)}, { signal: new AbortController().signal, cleanupTimeoutMs: 5000 })`,
    ],
    { stdio: 'ignore' },
  );
  let pid: number | undefined;
  try {
    const ended = once(owner, 'exit');
    pid = await started();
    owner.kill('SIGINT');
    expect(await ended).toEqual([null, 'SIGINT']);
    // Windows has no process group to pass it to: `kill` ends only the process it names.
    const alone = process.platform === 'win32';
    if (!alone) while (alive(pid)) await sleep(10);
    expect(alive(pid)).toBe(alone);
  } finally {
    owner.kill('SIGKILL');
    end(pid);
  }
});

// With no time at all, nothing can prove the end: the abort must not hide that.
it('reports with the abort reason that the end was not confirmed in time', async () => {
  const abort = new AbortController();
  const reason = new Error('deadline');
  const run = failure(
    runMigration(wrapped(''), url, { signal: abort.signal, cleanupTimeoutMs: 0 }),
  );
  const pid = await started();
  try {
    abort.abort(reason);
    const error = await run;
    const unconfirmed: unknown = expect.stringMatching(
      /not confirmed stopped|may still be running/,
    );
    expect(listedFailures(error)).toMatchObject([reason, { message: unconfirmed }]);
  } finally {
    end(pid);
  }
});

/**
 * Stands in for a process group, so no signal is really sent: the group ends at `endsAt`, and the
 * calls that `refuses` picks are answered with `EPERM`. Answers what was sent to it.
 */
function fakeGroup(endsAt: NodeJS.Signals, refuses: (signal: string | number) => boolean) {
  const sent: (string | number)[] = [];
  let ended = false;
  vi.spyOn(process, 'kill').mockImplementation((_, signal = 'SIGTERM') => {
    sent.push(signal);
    if (refuses(signal)) throw Object.assign(new Error('kill EPERM'), { code: 'EPERM' });
    if (ended) throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
    ended = signal === endsAt;
    return true;
  });
  return sent;
}

it('takes a passing EPERM from probing the group it is stopping for no failure', async () => {
  let refusals = 3;
  const sent = fakeGroup('SIGTERM', (signal) => signal === 0 && refusals-- > 0);
  await stopGroup(4321, 5000);
  expect(sent).not.toContain('SIGKILL');
});

it('reports an EPERM from probing that lasts as an end that was not confirmed', async () => {
  fakeGroup('SIGKILL', (signal) => signal === 0);
  await expect(stopGroup(4321, 100)).rejects.toMatchObject({
    code: 'timeout',
    cause: { code: 'EPERM' },
  });
});

it.each(['SIGTERM', 'SIGKILL'])('fails at once when %s is refused', async (refused) => {
  const sent = fakeGroup('SIGKILL', (signal) => signal === refused);
  await expect(stopGroup(4321, 100)).rejects.toMatchObject({ code: 'EPERM' });
  expect(sent.at(-1)).toBe(refused);
});

it('starts nothing once aborted', async () => {
  const reason = new Error('closed');
  const run = runMigration(node(write(`''`)), url, {
    signal: AbortSignal.abort(reason),
    cleanupTimeoutMs: 5000,
  });
  await expect(run).rejects.toBe(reason);
  expect(existsSync(file)).toBe(false);
});
