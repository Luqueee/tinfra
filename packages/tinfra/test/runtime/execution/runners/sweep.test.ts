import { afterEach, expect, it, vi } from 'vitest';
import { sweep } from '../../../../src/runtime/execution/runners/sweep';
import type { Sweep } from '../../../../src/runtime/execution/runners/sweep';

afterEach(() => {
  vi.restoreAllMocks();
});

/** What `finish()` throws; fails the test when it does not throw an `AggregateError`. */
function failure(s: Sweep): AggregateError {
  try {
    s.finish();
  } catch (error) {
    if (error instanceof AggregateError) return error;
  }
  throw new Error('finish() did not throw an AggregateError');
}

function collect() {
  const lines: string[] = [];
  return { lines, s: sweep({ log: (line) => lines.push(line) }) };
}

it('records passing steps and does not throw at the end', async () => {
  const { lines, s } = collect();
  await s.run('a', () => {});
  await s.run('b', async () => {});
  expect(() => s.finish()).not.toThrow();
  expect(s.steps).toEqual([
    { name: 'a', ok: true },
    { name: 'b', ok: true },
  ]);
  expect(lines).toEqual([
    '\n=== a',
    'PASS a',
    '\n=== b',
    'PASS b',
    '\n===== SWEEP SUMMARY',
    'PASS  a',
    'PASS  b',
  ]);
});

it('keeps running after a failure and reports it in the summary', async () => {
  const { lines, s } = collect();
  const boom = new Error('boom');
  await s.run('a', async () => {
    throw boom;
  });
  await s.run('b', () => {});
  expect(s.steps).toEqual([
    { name: 'a', ok: false, error: boom },
    { name: 'b', ok: true },
  ]);
  expect(lines).toContain('FAIL a: boom');
  expect(lines).toContain('PASS b');
  expect(() => s.finish()).toThrow();
  expect(lines.slice(-2)).toEqual(['FAIL  a  ← boom', 'PASS  b']);
});

it('records a synchronous throw like a rejection', async () => {
  const { s } = collect();
  await s.run('a', () => {
    throw new Error('sync');
  });
  expect(s.steps[0]).toMatchObject({ name: 'a', ok: false });
});

it('throws an aggregate with the count, the names and the step errors as causes', async () => {
  const { s } = collect();
  const one = new Error('one');
  const two = new TypeError('two');
  await s.run('a', () => {
    throw one;
  });
  await s.run('b', () => {});
  await s.run('c', () => {
    throw two;
  });
  const thrown = failure(s);
  expect(thrown.message).toBe('2 of 3 steps failed: a; c');
  expect(thrown.errors).toEqual([one, two]);
});

it('wraps a thrown value that is not an Error and keeps it on the step', async () => {
  const { lines, s } = collect();
  await s.run('a', () => {
    throw 'plain text';
  });
  expect(s.steps[0]?.error).toBe('plain text');
  expect(lines).toContain('FAIL a: plain text');
  expect(failure(s).errors).toEqual([new Error('plain text')]);
});

it('truncates messages to 600 characters after a step and 300 in the summary', async () => {
  const { lines, s } = collect();
  await s.run('long', () => {
    throw new Error('x'.repeat(1000));
  });
  expect(lines).toContain(`FAIL long: ${'x'.repeat(600)}`);
  expect(() => s.finish()).toThrow();
  expect(lines.at(-1)).toBe(`FAIL  long  ← ${'x'.repeat(300)}`);
});

it('does not throw with zero steps and still prints the summary', () => {
  const { lines, s } = collect();
  expect(() => s.finish()).not.toThrow();
  expect(lines).toEqual(['\n===== SWEEP SUMMARY']);
});

it('allows repeated names and runs after finish', async () => {
  const { s } = collect();
  await s.run('same', () => {});
  await s.run('same', () => {
    throw new Error('x');
  });
  expect(() => s.finish()).toThrow('1 of 2 steps failed: same');
  await s.run('later', () => {});
  expect(s.steps).toHaveLength(3);
});

it('logs with console.log by default', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const s = sweep();
  await s.run('a', () => {});
  expect(log).toHaveBeenCalledWith('\n=== a');
  expect(log).toHaveBeenCalledWith('PASS a');
});
