import { isDeepStrictEqual, types } from 'node:util';
import { isFields } from '../schema';
import type { Document } from './driver';

type Open = readonly [walkedWithPartner: Map<object, object>, partners: Set<object>];

/**
 * Whether two values are equal, with the fields of their objects and the entries of their maps in
 * the same order, which is the one a codec writes them in.
 */
function sameValue(a: unknown, b: unknown, open: Open): boolean {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null)
    return Object.is(a, b);
  // An object being walked has one partner, either way round: it ends a cycle, even for itself.
  const [pairs, partners] = open;
  const partner = pairs.get(a);
  if (partner !== undefined || partners.has(b)) return partner === b;
  if (a === b) return true;
  pairs.set(a, b);
  partners.add(b);
  const same = sameObject(a, b, open);
  pairs.delete(a);
  partners.delete(b);
  return same;
}

function sameObject(a: object, b: object, open: Open) {
  // The bytes of a view are a binary payload, not fields of a document.
  if (ArrayBuffer.isView(a)) return isDeepStrictEqual(a, b);
  // What another built-in holds is for `node:util` to read; only its own fields are walked.
  if (!types.isMap(a) && !Array.isArray(a) && !isFields(a))
    return isDeepStrictEqual(a, b) && sameFields(a, b, open, true);
  return (
    sameKind(a, b) &&
    (!types.isMap(a) || (types.isMap(b) && sameEntries(a, b, open))) &&
    sameFields(a, b, open, true)
  );
}

/** Whether two containers are of one class and, for arrays, one length. */
const sameKind = (a: object, b: object) =>
  Object.getPrototypeOf(a) === Object.getPrototypeOf(b) &&
  Object.prototype.toString.call(a) === Object.prototype.toString.call(b) &&
  (!Array.isArray(a) || (Array.isArray(b) && a.length === b.length));

const enumerableSymbols = (value: object) =>
  Object.getOwnPropertySymbols(value).filter((key) =>
    Object.prototype.propertyIsEnumerable.call(value, key),
  );

/** Whether two objects hold the same own fields, in the same order if `ordered`. */
function sameFields(a: object, b: object, open: Open, ordered: boolean) {
  const keys = Object.keys(a);
  const others = Object.keys(b);
  const symbols = enumerableSymbols(a);
  const sameField = (key: PropertyKey) =>
    Object.prototype.propertyIsEnumerable.call(b, key) &&
    sameValue(Reflect.get(a, key), Reflect.get(b, key), open);
  return (
    keys.length === others.length &&
    symbols.length === enumerableSymbols(b).length &&
    keys.every((key, index) => (!ordered || key === others[index]) && sameField(key)) &&
    symbols.every(sameField)
  );
}

// By position: keys that look alike cannot be told apart by looking them up.
function sameEntries(
  a: ReadonlyMap<unknown, unknown>,
  b: ReadonlyMap<unknown, unknown>,
  open: Open,
) {
  // `entries()` on both sides: a codec writes what it gives, and a class can override it.
  const others = b.entries();
  for (const [key, value] of a.entries()) {
    const next = others.next();
    if (next.done) return false;
    const [otherKey, other] = next.value;
    if (!sameValue(key, otherKey, open) || !sameValue(value, other, open)) return false;
  }
  return others.next().done === true;
}

/**
 * Whether two documents are stored the same: equal, and with their nested fields and map entries in
 * the same order, which a database keeps and compares. The order of the top-level keys does not
 * count.
 */
export const sameDocument = (a: Document, b: Document) =>
  Object.getPrototypeOf(a) === Object.getPrototypeOf(b) &&
  sameFields(a, b, [new Map(), new Set()], false);

/**
 * Whether a schema that answered `view` for `stored` keeps it: as it is, or in another form, as
 * `Buffer` for `Binary`, that `encode` stores the same.
 */
export const keeps = (stored: Document, view: Document, encode: (view: Document) => Document) =>
  sameDocument(view, stored) || sameDocument(encode(view), stored);
