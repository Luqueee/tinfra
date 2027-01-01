import { external } from '../../../src/infrastructure';
import { expectTypeOf } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';
import { vitest } from '../../../src/runtime/execution/runners/vitest';

const t = tinfra
  .bind('db', external({ url: 'postgres://db' }))
  .value('length', ({ db }) => db.url.length, { scope: 'test', needs: ['db'] });
const test = t.test(vitest);

test('gets what it uses, typed', { needs: ['db', 'length'] }, (values) => {
  expectTypeOf(values.db).toEqualTypeOf<Readonly<{ url: string }>>();
  expectTypeOf(values.length).toEqualTypeOf<number>();
});

test('does not get what it did not ask for', { needs: ['db'] }, (values) => {
  expectTypeOf(values).not.toHaveProperty('length');
});

// @ts-expect-error -- not a bound name
test('unknown', { needs: ['missing'] }, () => {});

test('takes options without needs', { timeout: 1000 }, ({ db }) => {
  expectTypeOf(db.url).toEqualTypeOf<string>();
});

test.skip('can be skipped', { needs: ['db'] }, () => {});
test.only('takes the options of Vitest', { needs: ['db'], timeout: 1000 }, () => {});
// @ts-expect-error -- not an option of Vitest
test('unknown option', { needs: ['db'], colour: 1 }, () => {});

test('infers callback bindings', ({ db, length }) => {
  expectTypeOf(db.url).toEqualTypeOf<string>();
  expectTypeOf(length).toEqualTypeOf<number>();
});

test('gets the signal of the test', { needs: ['db'] }, (_, { signal }) => {
  expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
});
test('gets the signal without options', ({ db }, { signal }) => {
  expectTypeOf(db.url).toEqualTypeOf<string>();
  expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
});

test('resolves a typed binding or an ordered tuple', { needs: [] }, async (_, { get }) => {
  expectTypeOf(await get('length')).toEqualTypeOf<number>();
  const [length, db] = await get(['length', 'db']);
  expectTypeOf(length).toEqualTypeOf<number>();
  expectTypeOf(db.url).toEqualTypeOf<string>();
  // @ts-expect-error -- not a bound name
  await get(['missing']);
});

test('gets beyond its needs', { needs: ['db'] }, async (values, { get }) => {
  expectTypeOf(values).not.toHaveProperty('length');
  expectTypeOf(await get('length')).toEqualTypeOf<number>();
});
