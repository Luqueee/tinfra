/** The values that `structuredClone` copies without losing what they are. */
const cloneable = (value: object) =>
  value instanceof Date ||
  value instanceof RegExp ||
  value instanceof ArrayBuffer ||
  ArrayBuffer.isView(value);

/**
 * A copy of a value for a schema to write into, or to tell later whether it was written into:
 * every value keeps its type, the `Buffer` and the classes of BSON included.
 */
// shortcut: private class fields are not copied; BSON does not store them either.
export function isolated(value: unknown, copies = new Map<object, unknown>()): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (copies.has(value)) return copies.get(value);
  if (Buffer.isBuffer(value)) return Buffer.from(value);
  if (cloneable(value)) {
    const clone = structuredClone(value);
    Reflect.setPrototypeOf(clone, Reflect.getPrototypeOf(value));
    return clone;
  }
  return filled(value, copies);
}

/** The copy of a value that holds others: kept before it is filled, for one that holds itself. */
function filled(value: object, copies: Map<object, unknown>): unknown {
  const next = (item: unknown) => isolated(item, copies);
  if (value instanceof Map) {
    const map = new Map<unknown, unknown>();
    copies.set(value, map);
    for (const [key, item] of value) map.set(next(key), next(item));
    return map;
  }
  if (value instanceof Set) {
    const set = new Set<unknown>();
    copies.set(value, set);
    for (const item of value) set.add(next(item));
    return set;
  }
  const copy = emptyLike(value);
  copies.set(value, copy);
  for (const key of Reflect.ownKeys(value)) {
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (!property) continue;
    if ('value' in property) property.value = next(property.value);
    Object.defineProperty(copy, key, property);
  }
  return copy;
}

/** An object of the same kind with nothing in it; an array keeps its length, holes at its end included. */
function emptyLike(value: object): object {
  if (!Array.isArray(value)) {
    const object = {};
    Reflect.setPrototypeOf(object, Reflect.getPrototypeOf(value));
    return object;
  }
  const array: unknown[] = [];
  array.length = value.length;
  return array;
}
