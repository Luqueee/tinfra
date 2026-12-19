import { afterAll, afterEach, expect, it } from 'bun:test';
import { bunTest } from '../../../../../src/runtime/execution/runners/bun';

const ran: string[] = [];

// The adapter declares real `bun:test` tests: if it swapped the arguments, none of these would run.
bunTest.test('runs the body with the options after it', { timeout: 1_000, retry: 1 }, async () => {
  await Promise.resolve();
  ran.push('test');
  return 'ignored';
});
bunTest.test.skip('does not run a skipped test', {}, () => {
  ran.push('skipped');
});
bunTest.afterAll(() => {
  ran.push('afterAll');
});
afterAll(() => {
  expect(ran).toEqual(['test', 'afterAll']);
});

afterEach(() => {
  delete process.env['TINFRA_OUTPUTS'];
});

it('has no outputs outside tinfra test', () => {
  expect(bunTest.outputs()).toBeUndefined();
});

it('reads the outputs tinfra test hands over', () => {
  process.env['TINFRA_OUTPUTS'] = JSON.stringify({ db: { url: 'postgres://db' } });
  expect(bunTest.outputs()).toEqual({ db: { url: 'postgres://db' } });
});

it('rejects outputs that are not those of a project', () => {
  process.env['TINFRA_OUTPUTS'] = JSON.stringify({ db: { port: 5432 } });
  expect(() => bunTest.outputs()).toThrow('TINFRA_OUTPUTS');
});
