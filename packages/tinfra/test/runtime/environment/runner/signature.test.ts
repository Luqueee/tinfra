import { runInThisContext } from 'node:vm';
import { expect, it } from 'vitest';
import { signatureNeeds } from '../../../../src/runtime/environment/runner/signature';

// The parameters are read from what the runner compiled these literals to.
type Flags = { readonly db: boolean; readonly api: boolean };
const empty: unknown = runInThisContext('async ({}) => {}');
const read = (fn: unknown): unknown => Reflect.apply(signatureNeeds, undefined, [fn]);

it.each([
  ['no parameters', () => {}, []],
  [
    'names',
    async ({ db, api }: Flags, { signal }: Flags & { signal: 0 }) => [db, api, signal],
    ['db', 'api'],
  ],
  ['a renamed name', ({ db: main }: Flags) => main, ['db']],
  ['a quoted key', ({ 'read-model': model }: { 'read-model': 1 }) => model, ['read-model']],
  [
    'nested patterns',
    ({ db: { url }, api }: { db: { url: 1 }; api: 2 }) => [url, api],
    ['db', 'api'],
  ],
  [
    'defaults and comments',
    ({ a = { x: [1, ')}'] }, /* c: } */ b = `}` }: { a?: object; b?: string }) => [a, b],
    ['a', 'b'],
  ],
  [
    'a function',
    async function named({ db }: Flags) {
      return db;
    },
    ['db'],
  ],
])('reads %s', (_, fn, names) => {
  expect(read(fn)).toEqual(names);
});

it('reads an empty pattern and a method', () => {
  const holder = {
    async run({ db }: Flags) {
      return db;
    },
  };
  expect(read(empty)).toEqual([]);
  expect(read(holder['run'].valueOf())).toEqual(['db']);
});

const key = 'db';
const plain = ({ db }: Flags) => db;
it.each([
  ['a single name', (values: Flags) => values],
  ['a rest element', ({ db, ...others }: Flags) => [db, others]],
  ['a computed key', ({ [key]: value }: Flags) => value],
  ['a bound function', plain.bind(null)],
  ['a built-in function', parseInt],
  [
    'a class',
    class {
      readonly db = 1;
    },
  ],
  ['a default with a regular expression', ({ db = /\)/ }: { db?: RegExp }) => db],
])('does not guess from %s', (_, fn) => {
  expect(read(fn)).toBeUndefined();
});
