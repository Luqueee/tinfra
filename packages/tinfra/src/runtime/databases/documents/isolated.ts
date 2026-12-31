import { isBoxedPrimitive, isDataView, isSharedArrayBuffer, isSymbolObject } from 'node:util/types';

type ViewConstructor = new (buffer: unknown, offset: number, length: number) => object;

const isViewConstructor = (value: unknown): value is ViewConstructor => typeof value === 'function';

/** A view like `value` over a copy of its memory, or nothing if that memory is not shared. */
function detachedView(value: ArrayBufferView, copies: Map<object, unknown>): object | undefined {
  // What a view says about itself can be overridden; the getter of the built-in cannot be.
  const owner: object = isDataView(value) ? DataView.prototype : Uint8Array.prototype;
  const buffer: unknown = Reflect.get(owner, 'buffer', value);
  if (!isSharedArrayBuffer(buffer)) return undefined;
  // The clone is a plain built-in view at the same place, still over the shared memory.
  const clone = structuredClone(value);
  const View: unknown = clone.constructor;
  if (!isViewConstructor(View)) throw new TypeError('Cannot copy a view of shared memory');
  const length = 'length' in clone ? Number(clone.length) : clone.byteLength;
  return new View(isolated(buffer, copies), clone.byteOffset, length);
}

/**
 * Shared memory, or a view of it, which `structuredClone` would not detach. The copy keeps the
 * offset and the size, and the fields that saw the same memory see the same copy.
 */
// shortcut: two `SharedArrayBuffer` objects over one memory get a copy each, and a growable one a
// fixed one; JavaScript cannot tell the former apart.
function detached(value: object, copies: Map<object, unknown>): object | undefined {
  let copy: object | undefined;
  if (isSharedArrayBuffer(value)) {
    // Not `slice`, which a subclass can override.
    const bytes = new Uint8Array(value);
    const memory = new SharedArrayBuffer(bytes.length);
    new Uint8Array(memory).set(bytes);
    copy = memory;
  } else if (ArrayBuffer.isView(value)) copy = detachedView(value, copies);
  if (!copy) return undefined;
  Reflect.setPrototypeOf(copy, Reflect.getPrototypeOf(value));
  copies.set(value, copy);
  return copy;
}

/** The values that `structuredClone` copies without losing what they are. */
const cloneable = (value: object) =>
  value instanceof Date ||
  value instanceof RegExp ||
  value instanceof ArrayBuffer ||
  ArrayBuffer.isView(value);

/** Puts in what a clone holds the copy that `next` gives of it, the entries in their order. */
function replaceHeld(value: object, next: (item: unknown) => unknown): void {
  // A `Map` and a `Set` are emptied and filled again, for a new key to keep its place.
  if (value instanceof Map) {
    const entries = [...value];
    value.clear();
    for (const [key, item] of entries) value.set(next(key), next(item));
    return;
  }
  if (value instanceof Set) {
    const items = [...value];
    value.clear();
    for (const item of items) value.add(next(item));
    return;
  }
  for (const key of Reflect.ownKeys(value)) {
    const item: unknown = Reflect.get(value, key);
    const copy = next(item);
    if (copy !== item) Reflect.set(value, key, copy);
  }
}

/** Replaces, within a clone that the caller owns, what still sees shared memory. */
function unshared(value: unknown, copies: Map<object, unknown>): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (copies.has(value)) return copies.get(value);
  const shared = detached(value, copies);
  if (shared) return shared;
  // Its memory is the clone's own, and the keys of a view are its elements.
  if (ArrayBuffer.isView(value)) return value;
  copies.set(value, value);
  replaceHeld(value, (item) => unshared(item, copies));
  return value;
}

/**
 * A `structuredClone` that has its own shared memory too: getters are read once into it, classes
 * are dropped, and the views over one buffer stay over one buffer.
 */
export const cloned = (value: unknown) => unshared(structuredClone(value), new Map());

/**
 * A copy of a value for a schema to write into, or to tell later whether it was written into:
 * every value keeps its type, the `Buffer` and the classes of BSON included.
 */
// shortcut: private class fields are not copied; BSON does not store them either.
export function isolated(value: unknown, copies = new Map<object, unknown>()): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (copies.has(value)) return copies.get(value);
  const shared = detached(value, copies);
  if (shared) return shared;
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

/**
 * An object of the same kind with no fields of its own; an array keeps its length, holes at its end
 * included, and a boxed primitive what it boxes.
 */
function emptyLike(value: object): object {
  if (!Array.isArray(value)) {
    // What it boxes is not a field: only a clone carries it over. A boxed `Symbol` has no clone.
    const object: object =
      isBoxedPrimitive(value) && !isSymbolObject(value) ? structuredClone(value) : {};
    Reflect.setPrototypeOf(object, Reflect.getPrototypeOf(value));
    return object;
  }
  const array: unknown[] = [];
  array.length = value.length;
  return array;
}
