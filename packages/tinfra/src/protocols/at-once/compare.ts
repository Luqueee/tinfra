import { isDeepStrictEqual } from 'node:util';
import type { Outcome, Reply, Serial } from './model';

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

export const outcomeOf = (replies: readonly Reply[], read: unknown): Outcome => ({
  accepted: replies
    .filter(({ ok }) => ok)
    .map(({ name }) => name)
    .toSorted(),
  read,
});

export const matches = (serial: readonly Serial[], got: Outcome): boolean =>
  serial.some(({ outcome }) => isDeepStrictEqual(outcome, got));

/** The order whose `read` differs least, then the one that accepted the most alike. */
export function closest([one, other]: readonly [Serial, Serial], got: Outcome) {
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
