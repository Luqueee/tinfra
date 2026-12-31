import { expectTypeOf } from 'vitest';
import { external } from '../../../src/infrastructure';
import { tinfra } from '../../../src/runtime/environment';
import type { Runner } from '../../../src/runtime/environment';

const t = tinfra
  .bind('db', external({ url: 'postgres://db' }))
  .bind('api', external({ url: 'http://api' }))
  .value('suiteValue', () => 'shared', { scope: 'suite' });
declare const runner: Runner;
declare const dynamic: ('db' | 'api')[];
declare const either: readonly ['db'] | readonly ['api'];
declare const key: 'db' | 'api';
declare const prefixed: ['db', ...'api'[]];
declare const suffixed: [...'api'[], 'db'];
type Url = { readonly url: string };
type Maybe = { readonly db?: Url; readonly api?: Url };

// A literal list is exact.
const literal = await t.start({ needs: ['db', 'api'] });
expectTypeOf(literal.values).toEqualTypeOf<{ readonly db: Url; readonly api: Url }>();
const nothing = await t.start({ needs: [] });
expectTypeOf(nothing.values).toEqualTypeOf<{}>();

// What the type of the list does not guarantee is optional.
const list = await t.start({ needs: dynamic });
expectTypeOf(list.values).toEqualTypeOf<Maybe>();
const keyed = await t.start({ needs: [key] });
expectTypeOf(keyed.values).toEqualTypeOf<Maybe>();
// @ts-expect-error a name that may not be asked is not certainly there
export const certain: Url = keyed.values.db;

// Fixed positions stay required, before or after the rest.
for (const needs of [prefixed, suffixed] as const) {
  const lab = await t.start({ needs });
  expectTypeOf(lab.values.db).toEqualTypeOf<Url>();
  expectTypeOf(lab.values.api).toEqualTypeOf<Url | undefined>();
}

// A union of lists stays correlated, and can be destructured.
const one = await t.start({ needs: either });
const { db: eitherDb, api: eitherApi } = one.values;
expectTypeOf(eitherDb).toEqualTypeOf<Url | undefined>();
expectTypeOf(eitherApi).toEqualTypeOf<Url | undefined>();
if (one.values.db) expectTypeOf(one.values.api).toEqualTypeOf<undefined>();
else expectTypeOf(one.values.api).toEqualTypeOf<Url>();

await t.run({ needs: ['db'] }, (values) => {
  expectTypeOf(values).toEqualTypeOf<{ readonly db: Url }>();
});
await t.run({ needs: [key] }, (values) => {
  expectTypeOf(values).toEqualTypeOf<Maybe>();
});

const test = t.test(runner);
for (const register of [test, test.skip, test.only]) {
  register('literal', { needs: ['db'] }, (values) => {
    expectTypeOf(values).toEqualTypeOf<{ readonly db: Url }>();
  });
  register('dynamic', { needs: dynamic }, (values) => {
    expectTypeOf(values).toEqualTypeOf<Maybe>();
  });
  register('either', { needs: either }, ({ db, api }) => {
    expectTypeOf(db).toEqualTypeOf<Url | undefined>();
    expectTypeOf(api).toEqualTypeOf<Url | undefined>();
  });
}
// Without `needs` a test still infers any binding.
test('inferred', ({ db, api }) => db.url + api.url);

// A value receives exactly its `needs`; without them, nothing.
t.value(
  'exact',
  (values) => {
    expectTypeOf(values).toEqualTypeOf<{ readonly db: Url }>();
  },
  { scope: 'test', needs: ['db'] },
);
t.value(
  'some',
  (values) => {
    expectTypeOf(values).toEqualTypeOf<Maybe>();
  },
  { scope: 'test', needs: dynamic },
);
const bare = t.value(
  'none',
  (values) => {
    expectTypeOf(values).toEqualTypeOf<{}>();
    return 1;
  },
  { scope: 'test' },
);
const seen = await bare.start({ needs: ['none'] });
expectTypeOf(seen.values.none).toEqualTypeOf<number>();

// Manual scopes follow the same rule.
const session = await t.runtime.session(['db']);
expectTypeOf(session.values).toEqualTypeOf<{ readonly db: Url }>();
const asked = await t.runtime.session([key]);
expectTypeOf(asked.values).toEqualTypeOf<Maybe>();
const suite = await session.suite(either);
expectTypeOf(suite.values.db).toEqualTypeOf<Url | undefined>();
expectTypeOf((await session.test(dynamic)).values).toEqualTypeOf<Maybe>();
expectTypeOf((await suite.test([key])).values).toEqualTypeOf<Maybe>();
expectTypeOf((await suite.test(['api'])).values).toEqualTypeOf<{ readonly api: Url }>();

// Generic code reads what it asked for by the same name, and cannot read a fixed one.
export async function generic<K extends 'db' | 'api'>(name: K, read: (name: K, url?: Url) => void) {
  const lab = await t.start({ needs: [name] });
  read(name, lab.values[name]);
  // @ts-expect-error `K` may be either name, so `db` is not certain
  const fixed: unknown = lab.values.db;
  return fixed;
}
export async function genericList<const L extends readonly ('db' | 'api')[]>(
  names: L,
  read: (names: L, value: unknown) => void,
) {
  const lab = await t.start({ needs: names });
  // @ts-expect-error a name of the type of the list need not be in it
  const fixed: unknown = lab.values.db;
  read(names, fixed);
}
