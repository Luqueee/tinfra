import { afterEach, expect, it, vi } from 'vitest';
import { stopGroup } from '../../../src/runtime/databases/command';

afterEach(() => vi.restoreAllMocks());

/** Stands in for a process group that refuses `SIGKILL` and stays. */
function refusingKill() {
  const sent: (string | number)[] = [];
  vi.spyOn(process, 'kill').mockImplementation((_, signal = 'SIGTERM') => {
    sent.push(signal);
    if (signal === 'SIGKILL') throw Object.assign(new Error('kill EPERM'), { code: 'EPERM' });
    return true;
  });
  return sent;
}

// What macOS answers while a group is exiting, when the probe came first.
it('says it was not confirmed, not just EPERM, when SIGKILL is refused with no time left', async () => {
  const sent = refusingKill();
  await expect(stopGroup(4321, 0)).rejects.toMatchObject({
    code: 'timeout',
    cause: { code: 'EPERM' },
  });
  expect(sent).toEqual(['SIGTERM', 0, 'SIGKILL']);
});

it('has nothing to confirm when SIGTERM finds no group, with no time at all', async () => {
  vi.spyOn(process, 'kill').mockImplementation(() => {
    throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
  });
  await expect(stopGroup(4321, 0)).resolves.toBeUndefined();
});

/** Answers each signal in turn with what `script` says, at the time it says. */
function timedGroup(
  script: [
    signal: NodeJS.Signals | 0,
    answer: 'ok' | 'ESRCH' | 'EPERM',
    at: number,
    later?: number,
  ][],
) {
  let now = 0;
  const sent: (string | number)[] = [];
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(process, 'kill').mockImplementation((_, signal = 'SIGTERM') => {
    const [expected, answer, at, later] = script[sent.length] ?? [];
    sent.push(signal);
    if (signal !== expected || at === undefined) throw new Error(`unexpected ${signal}`);
    now = at;
    // Time that passes once the call has returned, before anything awaiting it goes on.
    if (later !== undefined) queueMicrotask(() => (now = later));
    if (answer !== 'ok') throw Object.assign(new Error(`kill ${answer}`), { code: answer });
    return true;
  });
  return sent;
}

it.each<[string, number, Parameters<typeof timedGroup>[0], object]>([
  [
    'a probe that woke late finds no group',
    40,
    [
      ['SIGTERM', 'ok', 0],
      [0, 'ESRCH', 81.33],
    ],
    {},
  ],
  [
    'the first probe finds no group and there was no time at all',
    0,
    [
      ['SIGTERM', 'ok', 0],
      [0, 'ESRCH', 0.1],
    ],
    {},
  ],
  [
    'SIGKILL itself finds no group late',
    40,
    [
      ['SIGTERM', 'ok', 0],
      [0, 'ok', 45],
      ['SIGKILL', 'ESRCH', 45],
    ],
    {},
  ],
  [
    'the group is found gone late after SIGKILL',
    40,
    [
      ['SIGTERM', 'ok', 0],
      [0, 'ok', 20],
      ['SIGKILL', 'ok', 20],
      [0, 'ESRCH', 81.33],
    ],
    {},
  ],
  [
    'the group is found gone late after a refused probe and SIGKILL',
    40,
    [
      ['SIGTERM', 'ok', 0],
      [0, 'EPERM', 20],
      ['SIGKILL', 'EPERM', 20],
      [0, 'ESRCH', 84.67],
    ],
    { cause: { code: 'EPERM' } },
  ],
  [
    'SIGKILL is refused after a probe that woke late',
    40,
    [
      ['SIGTERM', 'ok', 0],
      [0, 'ok', 45],
      ['SIGKILL', 'EPERM', 45],
    ],
    { cause: { code: 'EPERM' } },
  ],
  [
    'SIGKILL entered in time is refused only after it',
    40,
    [
      ['SIGTERM', 'ok', 0],
      [0, 'ok', 20],
      ['SIGKILL', 'EPERM', 45],
    ],
    { cause: { code: 'EPERM' } },
  ],
  [
    'a late look finds no group after a refused probe',
    40,
    [
      ['SIGTERM', 'ok', 0],
      [0, 'EPERM', 20],
      ['SIGKILL', 'ok', 20],
      [0, 'ESRCH', 81.33],
    ],
    { cause: { code: 'EPERM' } },
  ],
  [
    'the wait before SIGKILL wakes late, which gets no further look',
    40,
    [
      ['SIGTERM', 'ok', 0],
      [0, 'EPERM', 0, 81],
      ['SIGKILL', 'ok', 81],
    ],
    { cause: { code: 'EPERM' } },
  ],
  [
    'the wait after SIGKILL wakes late, which gets no further look',
    40,
    [
      ['SIGTERM', 'ok', 0],
      [0, 'ok', 20],
      ['SIGKILL', 'ok', 20],
      [0, 'ok', 20, 81],
    ],
    {},
  ],
])('does not take it for confirmed when %s', async (_, budgetMs, script, extra) => {
  const sent = timedGroup(script);
  await expect(stopGroup(4321, budgetMs)).rejects.toMatchObject({
    code: 'timeout',
    message: `The migration command was not confirmed stopped within ${budgetMs} ms`,
    ...extra,
  });
  expect(sent).toHaveLength(script.length);
});

// The budget is [start, start + budgetMs): what counts is when the answer came back.
it('takes a group found gone in time for stopped, however late it gets to go on', async () => {
  timedGroup([
    ['SIGTERM', 'ok', 0],
    [0, 'ESRCH', 39.9, 50],
  ]);
  await expect(stopGroup(4321, 40)).resolves.toBeUndefined();
});
