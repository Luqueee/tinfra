import { afterEach, expect, it } from 'vitest';
import { nodeTest } from '../../../../../src/runtime/execution/runners/node';

afterEach(() => {
  delete process.env['TINFRA_OUTPUTS'];
});

it('has no outputs outside tinfra test', () => {
  expect(nodeTest.outputs()).toBeUndefined();
});

it('reads the outputs tinfra test hands over', () => {
  process.env['TINFRA_OUTPUTS'] = JSON.stringify({ db: { url: 'postgres://db' } });
  expect(nodeTest.outputs()).toEqual({ db: { url: 'postgres://db' } });
});

it('rejects outputs that are not those of a project', () => {
  process.env['TINFRA_OUTPUTS'] = JSON.stringify({ db: { port: 5432 } });
  expect(() => nodeTest.outputs()).toThrow('TINFRA_OUTPUTS');
});
