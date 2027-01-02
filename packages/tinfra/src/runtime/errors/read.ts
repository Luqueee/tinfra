// Reads of a thrown value that run none of its code: no getter, no proxy trap, no `toString`.
import { types } from 'node:util';

/** Marks the prototype of a Tinfra error class with its name, in every installed copy. */
export const TAG = Symbol.for('tinfra.error');

export const isOpaque = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !types.isProxy(value);

/** `value` and its prototypes, up to the first proxy. */
function chain(value: unknown, depth = 0): object[] {
  if (depth > 16 || !isOpaque(value)) return [];
  return [value, ...chain(Object.getPrototypeOf(value), depth + 1)];
}

/** A data property, own or inherited; an accessor counts as absent. */
export function field(value: unknown, key: PropertyKey): unknown {
  for (const object of chain(value)) {
    const found = Object.getOwnPropertyDescriptor(object, key);
    const data: unknown = found?.value;
    if (found) return data;
  }
  return undefined;
}

/** The names of the Tinfra classes of `value`; none when Tinfra did not define its class. */
export const tagsOf = (value: unknown): readonly unknown[] =>
  chain(value)
    .slice(1)
    .flatMap((prototype): unknown => Object.getOwnPropertyDescriptor(prototype, TAG)?.value ?? []);

/** At most `max` members of an array, and whether it has more. */
export function members(value: unknown, max: number) {
  if (!isOpaque(value) || !Array.isArray(value)) return { items: [], cut: false };
  const { length } = value;
  const items = Array.from({ length: Math.min(length, max) }, (_, index) => field(value, index));
  return { items, cut: length > max };
}
