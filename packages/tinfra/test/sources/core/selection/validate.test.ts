import { expect, it } from 'vitest';
import { validateSelections } from '../../../../src/sources/core/selection';

it('checks ids, uniqueness and default method', () => {
  expect(validateSelections([])).toBeDefined();
  for (const id of ['1bad', 'bad-name'])
    expect(validateSelections([{ id, path: '/' }])).toBeDefined();
  expect(
    validateSelections([
      { id: 'a', path: '/' },
      { id: 'a', path: '/x' },
    ]),
  ).toBeDefined();
  expect(
    validateSelections([
      { id: 'a', path: '/' },
      { id: 'b', path: '/', method: 'POST' },
    ]),
  ).toBeDefined();
  expect(
    validateSelections([
      { id: 'a', path: '/' },
      { id: 'b', path: '/', method: 'GET' },
    ]),
  ).toBeUndefined();
});
