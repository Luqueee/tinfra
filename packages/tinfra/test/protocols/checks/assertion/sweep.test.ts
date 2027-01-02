import { describe, expect, it } from 'vitest';
import { CheckError, check } from '../../../../src/protocols/checks/public';
import { http } from '../../../../src/protocols';

const report = async (sweep: Promise<unknown>) => {
  const error: unknown = await sweep.then(
    () => {},
    (thrown: unknown) => thrown,
  );
  if (CheckError.is(error)) return error;
  throw new Error('The sweep did not fail as a check');
};

it('passes when every step passed, also with repeated names', async () => {
  const done = check.sweep(async (step) => {
    await step('same', () => {});
    await step('same', async () => {});
  });
  await expect(done).resolves.toMatchObject({
    verdict: 'passed',
    scenarios: [
      { name: 'same', result: 'passed' },
      { name: 'same', result: 'passed' },
    ],
  });
});

it('runs the steps after a failed one, and names each failure at the end', async () => {
  const one = new Error('one');
  const ran: string[] = [];
  const error = await report(
    check.sweep(async (step) => {
      await step('a', () => {
        throw one;
      });
      await step('b', () => {
        ran.push('b');
      });
      await step('c', () => Promise.reject('plain text'));
    }),
  );
  expect(ran).toEqual(['b']);
  expect(error.report).toMatchObject({
    verdict: 'failed',
    violations: [
      { scenario: 'a', stage: 'step' },
      { scenario: 'c', stage: 'step' },
    ],
  });
  expect(error.message).toContain('2 of 3 steps failed');
  expect(error.message).toContain('step "c" threw: plain text');
  expect(error.cause).toMatchObject({ errors: [one, 'plain text'] });
});

it('waits for a step nobody awaited, and runs none once it is over', async () => {
  let kept: ((name: string, run: () => unknown) => Promise<void>) | undefined;
  const failed = await report(
    check.sweep((step) => {
      kept = step;
      void step('slow', async () => {
        await new Promise((done) => setTimeout(done, 10));
        throw new Error('late failure');
      });
    }),
  );
  expect(failed.message).toContain('late failure');
  await expect(kept?.('after', () => {})).rejects.toThrow('The sweep is over');
});

it('fails with what the body threw between steps', async () => {
  const error = await report(
    check.sweep(async (step) => {
      await step('a', () => {});
      throw new Error('outside');
    }),
  );
  expect(error.report.verdict).toBe('failed');
  expect(error.message).toContain('outside the steps: outside');
});

it('is incomplete when no step ran', async () => {
  const error = await report(check.sweep(() => {}));
  expect(error.report).toMatchObject({ verdict: 'incomplete' });
  expect(error.message).toContain('no step ran, so nothing was checked');
});

it('asks for a healthy run, not for `.result`, when the reference is refused', async () => {
  const client = http.client({
    baseUrl: 'http://shop.test',
    contract: http.define({
      buy: { method: 'POST', path: '/orders', responses: { 201: undefined } },
    }),
    fetch: async () => new Response(null, { status: 409 }),
  });
  const done = check.idempotency({ run: () => client.buy.call(), verify: () => true });
  await expect(done).rejects.toThrow('got 409. The healthy run must succeed.');
});

describe('a step that answers instead of throwing', () => {
  it.each([
    ['false', () => false, 'returned false'],
    ['a promise of false', async () => false, 'returned false'],
    ['a number', () => 0, 'returned a number'],
    ['a promise of an object', async () => ({}), 'returned a object'],
    ['a string', () => 'yes', 'returned a string'],
    ['null', () => null, 'returned a object'],
  ])('fails on %s', async (_, run, said) => {
    const error = await report(check.sweep((step) => step('answers', run)));
    expect(error.report).toMatchObject({
      verdict: 'failed',
      violations: [{ scenario: 'answers', stage: 'step' }],
      scenarios: [{ name: 'answers', result: 'failed' }],
    });
    expect(error.message).toContain(said);
    // A step that only answered threw nothing.
    expect(error.cause).toBeUndefined();
  });

  it('passes on `true` or nothing, also through a promise', async () => {
    const done = check.sweep(async (step) => {
      await step('true', () => true);
      await step('later true', async () => true);
      await step('nothing', () => undefined);
    });
    await expect(done).resolves.toMatchObject({ verdict: 'passed' });
  });

  it('lists an error outside the steps in the violations', async () => {
    const error = await report(
      check.sweep(() => {
        throw new Error('before any step');
      }),
    );
    expect(error.report).toMatchObject({ verdict: 'failed', violations: [{ stage: 'body' }] });
  });
});
