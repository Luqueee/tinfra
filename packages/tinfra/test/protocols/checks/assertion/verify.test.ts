import { strict as assert } from 'node:assert';
import { describe, expect, it } from 'vitest';
import { concurrency, idempotency, resilience } from '../../../../src/protocols/checks';
import type { AssertionResult } from '../../../../src/protocols/checks';
import { failure, fake, plain } from '../fakes';

const checked = (verify: () => unknown) => {
  const scenario = { ...plain, run: () => 1 };
  // As JavaScript can answer, whatever the types say.
  Reflect.set(scenario, 'verify', verify);
  return idempotency(scenario);
};

const holds = false as boolean;

describe.concurrent('what `verify` may answer', () => {
  it.each<[string, () => AssertionResult]>([
    ['an expression', () => !holds],
    [
      'a block with `return`',
      () => {
        return !holds;
      },
    ],
    ['an `assert`', () => assert.ok(true)],
    ['an async expression', async () => !holds],
    [
      'an async `assert`',
      async () => {
        assert.ok(true);
      },
    ],
    ['`undefined`', () => undefined],
    // A documented limit: Tinfra cannot see a forgotten `return`. The lint rule can.
    [
      'a block without `return`',
      () => {
        Number(holds);
      },
    ],
  ])('passes %s', async (_, verify) => {
    await expect(checked(verify)).resolves.toMatchObject({ verdict: 'passed' });
  });

  it.each<[string, () => unknown]>([
    ['`false`', () => holds],
    ['a promise of `false`', async () => holds],
    ['a failed `assert`', () => assert.ok(holds)],
    ['a failed async `assert`', async () => assert.ok(holds)],
  ])('fails on %s', async (_, verify) => {
    const error = await failure(checked(verify));
    expect(error.report).toMatchObject({ verdict: 'failed', violations: [{ stage: 'verify' }] });
  });

  it.each<[string, () => unknown]>([
    ['a number', () => 1],
    ['a promise of an object', async () => ({ state: 1 })],
  ])('refuses %s', async (_, verify) => {
    await expect(checked(verify)).rejects.toMatchObject({ code: 'scenario_failed' });
  });
});

describe.concurrent('options that a check does not have', () => {
  let ran = 0;
  const scenario = {
    ...plain,
    faults: fake().fault,
    run: () => {
      ran++;
      return 1;
    },
    verify: () => true,
  };

  it.each<[string, (options: typeof scenario) => Promise<unknown>]>([
    ['check.idempotency', idempotency],
    ['check.resilience', resilience],
    [
      'check.concurrency',
      ({ verify: _dropped, ...options }) =>
        Reflect.apply(concurrency, undefined, [{ ...options, run: { a: options.run } }]),
    ],
  ])('%s refuses them before anything runs', async (_, start) => {
    const typo = { ...scenario, fault: scenario.faults, verfy: () => false };
    const refused = start(typo);
    await expect(refused).rejects.toMatchObject({ code: 'scenario_failed' });
    await expect(refused).rejects.toThrow('Unknown option: `fault`, `verfy`');
    expect(ran).toBe(0);
  });

  it('refuses `retryOnce` where nothing is retried', async () => {
    const spread = { ...scenario, retryOnce: () => true };
    await expect(idempotency(spread)).rejects.toThrow('Unknown option: `retryOnce`');
  });
});
