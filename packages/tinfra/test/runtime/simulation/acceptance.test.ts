import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { explore, run } from '../../../src/runtime/simulation';
import type { Scenario } from '../../../src/runtime/simulation';
import { jittered, limits, replay, show, subscription, withdrawals } from './fixtures/scenarios';

const execute = promisify(execFile);
const bounded = { ...limits, maxRuns: 100 };

async function failureOf<State>(scenario: Scenario<State>) {
  const exploration = await explore(scenario, bounded);
  if (exploration.status !== 'failed') throw new Error(`explored to ${exploration.status}`);
  return exploration;
}

describe('known concurrency bugs', () => {
  it('finds the subscription expired after it was renewed', async () => {
    const { runs, failure } = await failureOf(subscription(false));
    expect(runs).toBe(2);
    expect(failure.status).toBe('check_failed');
    expect(show(failure.journal)).toEqual(['expiry.read:1', 'renewal.write:1', 'expiry.write:1']);
  });

  it('exhausts the orders when the write checks the version', async () => {
    const exploration = await explore(subscription(true), bounded);
    expect(exploration).toEqual({ status: 'exhausted', runs: 3 });
  });

  it('finds two withdrawals that both read first', async () => {
    const { failure } = await failureOf(withdrawals());
    expect(failure.status).toBe('check_failed');
    expect(show(failure.journal)).toEqual([
      'alice.read:1',
      'bob.read:1',
      'alice.withdraw:1',
      'bob.withdraw:1',
    ]);
  });

  it('repeats a found failure from its journal however the actors arrive', async () => {
    const { failure } = await failureOf(withdrawals());
    const expected = replay(failure.journal);
    const runs = await Promise.all(
      Array.from({ length: 1000 }, () => run(jittered(withdrawals()), expected, limits)),
    );
    const seen = new Set(runs.map(({ status, journal }) => JSON.stringify({ status, journal })));
    expect([...seen]).toEqual([
      JSON.stringify({ status: failure.status, journal: failure.journal }),
    ]);
  }, 30_000);
});

const entry = (journal: readonly string[], rest: object) => ({
  journal,
  outcomes: journal.map(() => 'completed'),
  unfinished: [],
  ...rest,
});
const race = ['expiry.read:1', 'renewal.write:1', 'expiry.write:1'];
const bothRead = ['alice.read:1', 'bob.read:1', 'alice.withdraw:1', 'bob.withdraw:1'];
const secondRun = { status: 'failed', runs: 2 };
const expected = {
  buggy: entry(race, { status: 'check_failed' }),
  fixed: entry(race, { status: 'completed' }),
  withdrawals: entry(bothRead, { status: 'check_failed' }),
  exploredBuggy: { ...secondRun, failure: entry(race, { status: 'check_failed' }) },
  exploredFixed: { status: 'exhausted', runs: 3 },
  exploredWithdrawals: { ...secondRun, failure: entry(bothRead, { status: 'check_failed' }) },
  limited: { status: 'run_limit', runs: 2 },
  names: entry(
    ['B', '__x', 'a', 'a:b', 'b', 'ä'].map((actor) => `${actor}.x:1`),
    { status: 'completed' },
  ),
  misuse: entry([], { status: 'invalid_step', actor: 'a' }),
  diverged: entry([], { status: 'diverged' }),
  cancelled: entry(['a.x:1'], { status: 'cancelled', outcomes: ['pending'] }),
  stalled: entry(['a.x:1'], {
    status: 'stalled',
    actor: 'a',
    phase: 'operation',
    outcomes: ['pending'],
  }),
};

describe('Node.js and Bun', () => {
  it('give the same statuses, run counts and journals', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'simulation-parity-'));
    try {
      const bundle = join(directory, 'entry.mjs');
      const source = join(import.meta.dirname, 'fixtures/entry.ts');
      // Under `bun test` the current executable is Bun.
      await execute(process.execPath, [
        'build',
        source,
        '--target=node',
        '--format=esm',
        `--outfile=${bundle}`,
      ]);
      const onNode = await execute('node', [bundle]);
      const onBun = await execute(process.execPath, [bundle]);
      expect(JSON.parse(onNode.stdout)).toEqual(expected);
      expect(onBun.stdout).toBe(onNode.stdout);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 60_000);
});
