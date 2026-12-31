import { tinfra } from 'tinfra';
import { external } from 'tinfra/resources';

const withDb = (t: typeof tinfra) => t.bind('db', external({ url: 'u' }));
const withCache = (t: ReturnType<typeof withDb>) => t.bind('cache', external({ url: 'c' }));

// A chain in application order exposes the bindings of every step.
export const stack = tinfra.pipe(withDb).pipe(withCache);
export const started: Promise<AsyncDisposable> = stack.start({ needs: ['db', 'cache'] });
// @ts-expect-error -- not a bound name
void stack.start({ needs: ['missing'] });

// `run` returns what the callback returns; `values` is the direct selection, `get` reaches every name.
export const url: Promise<string> = stack.run({ needs: ['db'] }, (values) => values.db.url);
export const other: Promise<string> = stack.run(
  { needs: [] },
  async (_values, { get }) => (await get('cache')).url,
);
// @ts-expect-error -- only the direct selection is in `values`
void stack.run({ needs: ['db'] }, (values) => typeof values.cache);
// @ts-expect-error -- not a bound name
void stack.run({ needs: ['missing'] }, () => undefined);

export const handle = async (): Promise<string[]> => {
  await using lab = await stack.start({ needs: ['cache'] });
  const [db, again] = await lab.get(['db', 'db']);
  // @ts-expect-error -- not part of the direct selection
  String(lab.values.db);
  // @ts-expect-error -- not a bound name
  void lab.get('missing');
  // @ts-expect-error -- a script handle has no `use`
  String(lab.use);
  return [lab.values.cache.url, db.url, again.url];
};
// @ts-expect-error -- `start` replaces `up`
String(stack.up);
// @ts-expect-error -- names are passed as `needs`
void stack.start(['db']);
