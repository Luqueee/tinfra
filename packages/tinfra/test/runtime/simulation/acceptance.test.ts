import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { run } from '../../../src/runtime/simulation';
import {
  bothReadFirst,
  jittered,
  limits,
  racingOrder,
  replay,
  show,
  subscription,
  withdrawals,
} from './fixtures/scenarios';

const execute = promisify(execFile);

describe('known concurrency bugs', () => {
  it('expires a subscription renewed after it was read', async () => {
    const result = await run(subscription(false), racingOrder, limits);
    expect(result.status).toBe('check_failed');
    expect(show(result.journal)).toEqual(['expiry.read:1', 'renewal.write:1', 'expiry.write:1']);
  });

  it('keeps the renewal when the write checks the version, in the same order', async () => {
    const result = await run(subscription(true), racingOrder, limits);
    expect(result.status).toBe('completed');
    expect(show(result.journal)).toEqual(['expiry.read:1', 'renewal.write:1', 'expiry.write:1']);
  });

  it('withdraws twice when both read first', async () => {
    const result = await run(withdrawals(), bothReadFirst, limits);
    expect(result.status).toBe('check_failed');
    expect(show(result.journal)).toEqual([
      'alice.read:1',
      'bob.read:1',
      'alice.withdraw:1',
      'bob.withdraw:1',
    ]);
  });

  it('repeats a failure from its journal however the actors arrive', async () => {
    const failure = await run(withdrawals(), bothReadFirst, limits);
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
const expected = {
  buggy: entry(race, { status: 'check_failed' }),
  fixed: entry(race, { status: 'completed' }),
  withdrawals: entry(['alice.read:1', 'bob.read:1', 'alice.withdraw:1', 'bob.withdraw:1'], {
    status: 'check_failed',
  }),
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
  it('give the same statuses and journals', async () => {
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
