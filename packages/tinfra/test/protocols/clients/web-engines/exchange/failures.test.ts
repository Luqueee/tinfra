import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { reservedBytes } from '../../../../../src/protocols/clients/web/exchange';
import { drivers, order, post, script } from './origin';
import { harness } from './harness';

describe.each(drivers)('%s observation failures', (_name, driver) => {
  const { fresh } = harness(driver);

  it('rejects competing and overlapping selectors before a second action', async () => {
    await using page = await fresh();
    let calls = 0;
    const action = () => void (calls += 1);
    await expect(
      page.observe({ a: order, b: { ...order, path: '/:name' } }, action),
    ).rejects.toThrow('two selectors');
    const none: Record<string, typeof order> = {};
    await expect(page.observe(none, action)).rejects.toThrow('empty');
    const first = page.observe(order, script(page, post('/slow', '{}')), { timeoutMs: 1000 });
    const failed = expect(first).rejects.toThrow('did not complete');
    await expect(page.observe(order, action)).rejects.toThrow('two selectors');
    await failed;
    expect(calls).toBe(0);
    expect(reservedBytes()).toBe(0);
  }, 60_000);

  it('keeps the reason of an abort and the error of the action', async () => {
    await using page = await fresh();
    const reason = new Error('stop');
    let calls = 0;
    await expect(
      page.observe(order, () => void (calls += 1), { signal: AbortSignal.abort(reason) }),
    ).rejects.toBe(reason);
    expect(calls).toBe(0);
    const controller = new AbortController();
    const pending = page.observe(
      order,
      () => void setTimeout(() => controller.abort(reason), 100),
      {
        signal: controller.signal,
      },
    );
    await expect(pending).rejects.toBe(reason);
    const failure = new Error('click failed');
    await expect(
      page.observe(order, async () => {
        await script(page, post('/orders', '{}'))();
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(reservedBytes()).toBe(0);
  }, 60_000);

  it('ends a validation that never settles at the deadline', async () => {
    await using page = await fresh();
    const stuck = z.unknown().refine(() => new Promise<boolean>(() => undefined));
    await expect(
      page.observe({ ...order, responses: { 201: stuck } }, script(page, post('/orders', '{}')), {
        timeoutMs: 1500,
      }),
    ).rejects.toThrow('the action or the validation did not complete');
    expect(reservedBytes()).toBe(0);
  }, 60_000);

  it('rejects at once when the page closes', async () => {
    const page = await fresh();
    await expect(page.observe(order, () => page.close())).rejects.toThrow('page closed');
    expect(reservedBytes()).toBe(0);
  }, 60_000);
});
