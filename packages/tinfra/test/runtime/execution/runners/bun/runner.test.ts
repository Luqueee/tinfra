import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { afterAll, expect, it } from 'bun:test';
import { bunTest } from '../../../../../src/runtime/execution/runners/bun';

const ran: string[] = [];
const signals: (AbortSignal | undefined)[] = [];

// The adapter declares real `bun:test` tests: if it swapped the arguments, none of these would run.
bunTest.test('runs the body with the options after it', { timeout: 1_000, retry: 1 }, async () => {
  await Promise.resolve();
  ran.push('test');
  return 'ignored';
});
bunTest.test.skip('does not run a skipped test', {}, () => {
  ran.push('skipped');
});
bunTest.test('aborts when the timeout of the test passes', { timeout: 500 }, (context) => {
  signals.push(context?.signal);
});
bunTest.test('accepts a timeout that never passes', { timeout: Infinity }, (context) => {
  signals.push(context?.signal);
});
bunTest.afterAll(() => {
  ran.push('afterAll');
});
afterAll(() => {
  expect(ran).toEqual(['test', 'afterAll']);
});

it('gives a signal only to a test with a timeout, and aborts it then', async () => {
  const [limited, unlimited] = signals;
  expect(unlimited).toBeUndefined();
  if (!limited) throw new Error('Expected a signal');
  if (!limited.aborted) await once(limited, 'abort');
  expect(limited.reason).toMatchObject({ name: 'TimeoutError' });
});

// `tinfra test` sets it in a preload: a variable of the OS environment would reach `Bun.spawn`.
it('takes the connection out of the environment while it loads, and keeps it', () => {
  const entry = resolve(import.meta.dirname, '../../../../../src/runtime/execution/runners/bun');
  // What the test process sees: the adapter answers, and a process it starts inherits nothing.
  const script = `
    process.env.TINFRA_CONNECTION = 'secret';
    const { bunTest } = await import(${JSON.stringify(entry)});
    const child = Bun.spawnSync([process.execPath, '-p', 'process.env.TINFRA_CONNECTION ?? "none"']);
    console.log(bunTest.connection(), child.stdout.toString().trim());`;
  const { stdout } = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    env: { ...process.env, TINFRA_CONNECTION: undefined },
  });
  expect(stdout.trim()).toBe('secret none');
});
