// Keeps the positions of what a user's file throws true, for whoever reports the failure.
import { types } from 'node:util';

const position = Symbol.for('tinfra.position');
// V8 has one native getter for `stack`.
const native: unknown = Reflect.get(
  Object.getOwnPropertyDescriptor(new Error('probe'), 'stack') ?? {},
  'get',
);
const bundler = /[\\/]rolldown[\\/]dist[\\/]/;

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !types.isProxy(value);

const own = (value: object, key: string): unknown =>
  Object.getOwnPropertyDescriptor(value, key)?.value;

/** Formats the stack now, while the source maps apply; the engine keeps the result. */
function formatted(error: object): string {
  const found = Object.getOwnPropertyDescriptor(error, 'stack');
  if (!found) return '';
  // Bun keeps the stack as data.
  const stack: unknown =
    'value' in found
      ? found.value
      : Reflect.get(found, 'get') === native
        ? found.get?.call(error)
        : undefined;
  return typeof stack === 'string' ? stack : '';
}

/**
 * The bundler lists what is wrong behind a getter of its own. It is the only getter read here, and
 * only on an error that the bundler itself created.
 */
function locate(error: object, stack: string): void {
  const first = stack.split('\n').find((line) => /^\s+at /.test(line));
  if (first === undefined || !bundler.test(first)) return;
  const errors: unknown = Reflect.get(error, 'errors');
  const one: unknown = Array.isArray(errors) ? errors[0] : undefined;
  if (!isObject(one)) return;
  const loc = own(one, 'loc');
  const at = isObject(loc) ? loc : {};
  const column = own(at, 'column');
  Reflect.defineProperty(error, position, {
    value: {
      code: own(one, 'code'),
      file: own(at, 'file') ?? own(one, 'id'),
      line: own(at, 'line'),
      // The bundler counts columns from 0.
      column: typeof column === 'number' ? column + 1 : undefined,
    },
  });
}

function place(error: unknown, depth = 0): void {
  if (depth > 5 || !isObject(error)) return;
  locate(error, formatted(error));
  place(own(error, 'cause'), depth + 1);
}

function sourceMaps(enabled: boolean): void {
  const set: unknown = Reflect.get(process, 'setSourceMapsEnabled');
  // Under Bun the positions of a bundled file stay unknown, whatever the switch says.
  if (typeof set === 'function') Reflect.apply(set, process, [enabled]);
}

let loading = 0;
let restore = (): void => {};

function begin(): () => void {
  // Bun has the switch but not the setting to read back.
  const before: unknown = process.sourceMapsEnabled;
  sourceMaps(true);
  return () => sourceMaps(before === true);
}

/** Runs a load of bundled user code so that what it throws points into the user's files. */
export async function placed<T>(load: () => Promise<T>): Promise<T> {
  if (loading++ === 0) restore = begin();
  try {
    return await load();
  } catch (error) {
    place(error);
    throw error;
  } finally {
    if (--loading === 0) restore();
  }
}
