import { expectTypeOf } from 'vitest';
import { external, service } from '../../../src/infrastructure';
import { ref } from '../../../src';
import { tinfra } from '../../../src/runtime/environment';
import type { Bindings, ResourceBinding, Tinfra } from '../../../src/runtime/environment';

const withDb = <B extends Bindings>(t: Tinfra<B>) => t.bind('db', external({ url: 'u' }));
type Db = { readonly db: ResourceBinding<{ readonly url: string }> };
// Needs `db` from the previous steps: the handles of its factory are typed by the stack it receives.
const withApi = (t: Tinfra<Db>) =>
  t.bind('api', ({ db }) =>
    service({ command: ['api'], env: { DB: ref(db, 'url') }, ready: { type: 'http', path: '/' } }),
  );

const stack = tinfra
  .pipe(withDb)
  .pipe(withApi)
  .pipe((t) => t.configure({ cleanupTimeoutMs: 1000 }));

// Each step sees the bindings of the previous ones and the result exposes all of them.
const env = await stack.start({ needs: ['db', 'api'] });
expectTypeOf(env.values.db).toEqualTypeOf<Readonly<{ url: string }>>();
expectTypeOf(env.values.api).toEqualTypeOf<Readonly<{ url: string; log: string }>>();
// @ts-expect-error -- not a bound name
void stack.start({ needs: ['missing'] });

// The piped form is the nested form.
expectTypeOf(stack).toEqualTypeOf(withApi(withDb(tinfra)).configure({ cleanupTimeoutMs: 1000 }));

// A step that needs a binding the previous stack lacks does not compile.
// @ts-expect-error -- `db` is not bound yet
void tinfra.pipe(withApi);
// @ts-expect-error -- `db` is not bound yet
void tinfra.bind('other', external({ url: 'u' })).pipe(withApi);

// pipe returns whatever the function returns, even a value that is not a Tinfra.
expectTypeOf(tinfra.pipe(() => 1)).toEqualTypeOf<number>();
expectTypeOf(tinfra.pipe((t) => t.sources())).toEqualTypeOf(tinfra.sources());

// An inline callback receives the stack so far.
void tinfra.pipe(withDb).pipe((t) => {
  void t.start({ needs: ['db'] });
  // @ts-expect-error -- `api` is not bound yet
  void t.start({ needs: ['api'] });
  return t;
});
