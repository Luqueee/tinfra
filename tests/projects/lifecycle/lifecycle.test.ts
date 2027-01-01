import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { assertReleased, checkTypes, cleanup, configure, installTest, run, setup } from './support';
import type { Context } from './support';

let context: Context;
beforeAll(() => {
  context = setup();
}, 95_000);
afterAll(() => {
  if (context) cleanup(context);
});

it('prepares clients without starting services and runs isolated sessions', () => {
  const scenarios: readonly { name: 'checkout' | 'returns'; relaxed: boolean }[] = [
    { name: 'checkout', relaxed: false },
    { name: 'returns', relaxed: true },
  ];
  for (const { name, relaxed } of scenarios) {
    configure(context, { name, relaxed });
    const generation = run(context, 'generate');
    expect(generation.status, generation.stderr).toBe(0);
    expect(existsSync(join(context.root, `${name}-billing.pid`))).toBe(false);
    expect(existsSync(join(context.root, `${name}-orders.pid`))).toBe(false);
    installTest(context, name);
    checkTypes(context);
    const execution = run(context, 'test');
    expect(execution.status, execution.stdout + execution.stderr).toBe(0);
    assertReleased(context, name);
  }
}, 90_000);

it('closes both owned services if Express never becomes ready', () => {
  configure(context, { name: 'broken', fail: true });
  const generation = run(context, 'generate');
  expect(generation.status, generation.stdout + generation.stderr).toBe(0);
  expect(existsSync(join(context.root, 'broken-orders.pid'))).toBe(false);
  expect(existsSync(join(context.root, 'broken-billing.pid'))).toBe(false);
  const execution = run(context, 'test');
  expect(execution.status, execution.stdout + execution.stderr).toBe(1);
  expect(execution.stderr).toContain('Resource orders failed during ready');
  assertReleased(context, 'broken');
}, 40_000);
