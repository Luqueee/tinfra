// Reads of a thrown value that run none of its code: no getter, no proxy trap, no `toString`.
import { types } from 'node:util';

/** `value` and its prototypes, up to the first proxy. */
export function chain(value: unknown, depth = 0): object[] {
  if (depth > 16 || typeof value !== 'object' || value === null || types.isProxy(value)) return [];
  return [value, ...chain(Object.getPrototypeOf(value), depth + 1)];
}

/** A data property, own or inherited; an accessor counts as absent. */
export function field(value: unknown, key: PropertyKey): unknown {
  for (const object of chain(value)) {
    const found = Object.getOwnPropertyDescriptor(object, key);
    if (found) return found.value;
  }
  return undefined;
}
