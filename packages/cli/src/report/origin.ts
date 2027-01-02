// Whether Tinfra made an error, which is what allows its message and stack to be printed.
import { types } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chain, field } from './read';

// Every installed copy of Tinfra adds where its code lives; the CLI adds its own.
const copies = (): Iterable<unknown> => {
  const registered: unknown = Reflect.get(globalThis, Symbol.for('tinfra.sources'));
  return registered instanceof Set ? registered : [];
};
const cli = new URL('../', import.meta.url);

// V8 has one native getter for `stack`; formatting reads `name` and `message`, which must be data.
const native: unknown = Reflect.get(
  Object.getOwnPropertyDescriptor(new Error('probe'), 'stack') ?? {},
  'get',
);

function stackOf(error: object): string {
  const own = Object.getOwnPropertyDescriptor(error, 'stack');
  if (!own) return '';
  if ('value' in own) return typeof own.value === 'string' ? own.value : '';
  const safe = Reflect.get(own, 'get') === native && typeof field(error, 'name') === 'string';
  const stack: unknown = safe ? own.get?.call(error) : undefined;
  return typeof stack === 'string' ? stack : '';
}

export const isError = (value: unknown): value is object =>
  types.isNativeError(value) || chain(value).includes(Error.prototype);

/** The stack frames of `error`, without its header. */
export function framesOf(error: object): string[] {
  const message = field(error, 'message');
  if (typeof message !== 'string') return [];
  const stack = stackOf(error);
  const at = message === '' ? -1 : stack.indexOf(message);
  const rest = at < 0 ? stack : stack.slice(at + message.length);
  return rest.split('\n').filter((line) => /^\s+at /.test(line));
}

/** Whether a stack frame is in the code of Tinfra. */
export const ofTinfra = (frame: string): boolean =>
  [...copies(), cli.pathname, fileURLToPath(cli)].some(
    (root) => typeof root === 'string' && frame.includes(root),
  );

/** An error of the Tinfra family, or one created by code of Tinfra. */
export function madeByTinfra(error: object): boolean {
  if (chain(error).some((link) => Object.hasOwn(link, Symbol.for('tinfra.error')))) return true;
  return ofTinfra(framesOf(error)[0] ?? '');
}
