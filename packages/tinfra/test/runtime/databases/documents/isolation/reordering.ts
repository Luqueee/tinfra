import { z } from 'zod';

/** Schemas that hold `nested` as a map or a class instance, and what each does when given it again. */

type Fields = Record<string, unknown>;
type Entries = [string, unknown][];
type Case = [string, z.ZodType, () => { nested: object }];

class Instance {
  [field: string]: unknown;
  constructor(fields: Fields) {
    Object.assign(this, fields);
  }
}
class Box {
  constructor(readonly inner: Map<string, unknown>) {}
}

export const reversed = (value: object): Fields =>
  Object.fromEntries(Object.entries(value).toReversed());

export function reverseInPlace<T extends Fields>(fields: T) {
  for (const key of Object.keys(fields).toReversed()) {
    const kept = fields[key];
    delete fields[key];
    Object.assign(fields, { [key]: kept });
  }
  return fields;
}

function reverseMapInPlace(map: Map<string, unknown>) {
  const entries = [...map].toReversed();
  map.clear();
  for (const [key, value] of entries) map.set(key, value);
  return map;
}

/** Makes `hold` of the plain `nested` it reads, and does `again` with what it made before. */
const holding = <Plain extends object, Held extends object>(
  kind: abstract new (...args: never[]) => Held,
  hold: (plain: Plain) => Held,
  again: (held: Held) => Held,
) =>
  z.custom<{ nested: Plain }>().transform(({ nested }) => {
    const given: object = nested;
    return { nested: given instanceof kind ? again(given) : hold(nested) };
  });

const letters = () => ({ nested: { a: 1, b: 2 } });
const numbers = () => ({ nested: { 1: 'one', 2: 'two' } });

/** The same four behaviours for each way of holding a nested document. */
function behaviours<Held extends object>(
  what: string,
  kind: abstract new (...args: never[]) => Held,
  form: {
    make: (entries: Entries) => Held;
    entries: (held: Held) => Entries;
    reverse: (held: Held) => Held;
  },
) {
  const { make, entries, reverse } = form;
  const schema = (again: (held: Held) => Held) =>
    holding(kind, (plain: object) => make(Object.entries(plain)), again);
  const named = (name: string, again: (held: Held) => Held): Case => [name, schema(again), letters];
  return {
    inPlace: named(`reverses a ${what} in place`, reverse),
    returned: named(`returns a reversed ${what}`, (held) => make(entries(held).toReversed())),
    same: named(`returns the ${what} it made`, (held) => held),
    copy: named(`returns a copy of the ${what}`, (held) => make(entries(held))),
  };
}

const maps = behaviours('map', Map<string, unknown>, {
  make: (entries) => new Map(entries),
  entries: (held) => [...held],
  reverse: reverseMapInPlace,
});
const instances = behaviours('class instance', Instance, {
  make: (entries) => new Instance(Object.fromEntries(entries)),
  entries: Object.entries,
  reverse: reverseInPlace,
});

/** A map whose numeric keys are not in the order an object would give them. */
const backwards = (plain: object) => new Map(Object.entries(plain).toReversed());

const sorted = (entries: Iterable<[string, unknown]>) =>
  new Map([...entries].toSorted(([a], [b]) => a.localeCompare(b)));

export const reversing: Case[] = [
  maps.inPlace,
  maps.returned,
  instances.inPlace,
  instances.returned,
  [
    'reverses a map of numeric keys in place',
    holding(Map<string, unknown>, backwards, reverseMapInPlace),
    numbers,
  ],
  [
    'reverses a map inside a class instance inside a map in place',
    holding(
      Map<string, Box>,
      (plain: { in: { inner: object } }) =>
        new Map([['in', new Box(new Map(Object.entries(plain.in.inner)))]]),
      (held) => {
        for (const box of held.values()) reverseMapInPlace(box.inner);
        return held;
      },
    ),
    () => ({ nested: { in: { inner: letters().nested } } }),
  ],
];

/** One that writes into what it holds and one that answers another. */
export const reversingOnServer = [maps.inPlace, instances.returned];

export const stable: Case[] = [
  maps.same,
  maps.copy,
  instances.same,
  instances.copy,
  [
    'sorts a map every time',
    holding(Map<string, unknown>, (plain: object) => sorted(Object.entries(plain)), sorted),
    () => ({ nested: { b: 2, a: 1 } }),
  ],
  [
    'returns a map of numeric keys out of numeric order',
    holding(Map<string, unknown>, backwards, (held) => held),
    numbers,
  ],
];

/** A map and a class instance in a cycle each. */
export function cycles() {
  // Through an object: Bun cannot compare a map that holds itself directly.
  const map = new Map<string, unknown>();
  map.set('back', { map });
  const instance = new Instance({});
  instance['self'] = instance;
  return { map, instance };
}
