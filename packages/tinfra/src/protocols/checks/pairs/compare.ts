import { isDeepStrictEqual } from 'node:util';
import type { Injection } from '../fault';

/** What `read` saw and which operations the application accepted. */
export interface Observed {
  /** The names of the accepted operations, sorted. */
  readonly accepted: readonly string[];
  readonly read: unknown;
}

/** What one operation after the other leaves. */
export interface Serial {
  /** The names of the operations, first to last. */
  readonly order: readonly string[];
  readonly outcome: Observed;
}

/** Stands for the id of an attempt, which Tinfra made new and so must not count as a difference. */
export const ID = '‹id›';

export interface Difference {
  readonly path: string;
  readonly expected: unknown;
  readonly got: unknown;
}

const isPlain = (value: unknown): value is object => {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

/** Replaces the id in the texts and keys of arrays and plain objects; the rest stays as it is. */
export function withoutId(value: unknown, id: string): unknown {
  if (typeof value === 'string') return value.replaceAll(id, ID);
  if (Array.isArray(value)) return value.map((one) => withoutId(one, id));
  if (!isPlain(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, one]) => [key.replaceAll(id, ID), withoutId(one, id)]),
  );
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** Lists of another length are shown whole: item by item they are hard to read. */
const sameShape = (a: object, b: object) =>
  Object.getPrototypeOf(a) === Object.getPrototypeOf(b) &&
  (!Array.isArray(a) || (Array.isArray(b) && a.length === b.length));

/** One entry for every innermost place where two values differ. */
export function differences(
  expected: unknown,
  got: unknown,
  path: readonly string[] = [],
): Difference[] {
  if (isDeepStrictEqual(expected, got)) return [];
  if (isObject(expected) && isObject(got) && sameShape(expected, got)) {
    const keys = new Set([...Object.keys(expected), ...Object.keys(got)]);
    const inside = [...keys].flatMap((key) =>
      differences(Reflect.get(expected, key), Reflect.get(got, key), [...path, key]),
    );
    if (inside.length > 0) return inside;
  }
  return [{ path: path.join('.'), expected, got }];
}

export const observedOf = (
  replies: readonly { readonly name: string; readonly ok: boolean }[],
  read: unknown,
): Observed => ({
  accepted: replies
    .filter(({ ok }) => ok)
    .map(({ name }) => name)
    .toSorted(),
  read,
});

export const matches = (serial: readonly Serial[], got: Observed): boolean =>
  serial.some(({ outcome }) => isDeepStrictEqual(outcome, got));

/** The order whose `read` differs least, then the one that accepted the most alike. */
export function closest([one, other]: readonly [Serial, Serial], got: Observed) {
  const score = ({ order, outcome }: Serial) => ({
    order,
    accepted: outcome.accepted,
    differences: differences(outcome.read, got.read),
    mismatches: order.filter(
      (name) => outcome.accepted.includes(name) !== got.accepted.includes(name),
    ).length,
  });
  const [first, second] = [score(one), score(other)];
  const nearer =
    second.differences.length - first.differences.length || second.mismatches - first.mismatches;
  return nearer < 0 ? second : first;
}

/** Which operation a fault reached, by its place in `run`, and what it did to it. */
export interface Hit {
  readonly who: number | 'unproven';
  readonly label: string;
}

/**
 * The calls that a fault broke. A delay is a condition of every run with these faults: how many
 * calls met it, and how far it got when a submission ended, follows from what the application does.
 */
export const exposureOf = (injections: readonly Injection[]): readonly Hit[] =>
  injections.flatMap(({ submission, label, effect }) =>
    effect === 'failed' || effect === 'cut' ? [{ who: submission, label }] : [],
  );

const each = ({ who, label }: Hit) => `${who} ${label}`;
const labels = (hits: readonly Hit[]) => hits.map(({ label }) => label).toSorted();

export const sameExposure = (one: readonly Hit[], other: readonly Hit[]): boolean =>
  isDeepStrictEqual(one.map(each).toSorted(), other.map(each).toSorted());

/** Every hit that names its operation is also one of `whole`, as many times. */
function within(part: readonly Hit[], whole: readonly Hit[]): boolean {
  const left = whole.map(each);
  return part
    .filter(({ who }) => who !== 'unproven')
    .every((hit) => {
      const at = left.indexOf(each(hit));
      if (at >= 0) left.splice(at, 1);
      return at >= 0;
    });
}

/**
 * The orders that ran under the conditions of a pair. A hit that names no operation is only
 * comparable when both orders exposed each operation alike, so it does not matter whose it was.
 */
export function comparable<Order extends { readonly exposure: readonly Hit[] }>(
  got: readonly Hit[],
  orders: readonly [Order, Order],
): Order[] {
  const [one, other] = orders;
  const alike = sameExposure(one.exposure, other.exposure);
  if (!alike && got.some(({ who }) => who === 'unproven')) return [];
  return orders.filter(
    ({ exposure }) => isDeepStrictEqual(labels(exposure), labels(got)) && within(got, exposure),
  );
}
