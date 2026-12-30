import { tinfra } from 'tinfra';
import type { StackHandle, StackOptions, StackUse, Tinfra, UseBindings } from 'tinfra';
import { external } from 'tinfra/resources';

const withDb = (t: typeof tinfra) => t.bind('db', external({ url: 'u' }));
const withCache = (t: ReturnType<typeof withDb>) => t.bind('cache', external({ url: 'c' }));

// A chain in application order exposes the bindings of every step.
export const stack = tinfra.pipe(withDb).pipe(withCache);
export const started: Promise<AsyncDisposable> = stack.start(['db', 'cache']);
// @ts-expect-error -- not a bound name
void stack.start(['missing']);

type Bound = typeof stack extends Tinfra<infer B> ? B : never;
// `run` returns what the callback returns; `use` is typed per name, as in tests.
export const options: StackOptions<['db']> = { needs: ['db'] };
export const url: Promise<string> = stack.run(options, async ({ use }) => (await use('db')).url);
export const handle: Promise<StackHandle<Bound>> = stack.up({ needs: ['cache'] });
export const reuse = (running: StackUse<Bound>): UseBindings<Bound> => running.use;
// @ts-expect-error -- not a bound name
void stack.run({ needs: ['missing'] }, () => undefined);
