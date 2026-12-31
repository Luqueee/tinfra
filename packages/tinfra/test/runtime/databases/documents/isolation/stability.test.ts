import { Binary } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { documentClient } from '../../../../../src/runtime/databases/documents/client';
import { openCollections } from '../../../../../src/runtime/databases/documents/collections';
import type { CollectionDriver } from '../../../../../src/runtime/databases/documents/driver';
import { misuse } from '../../support';
import { bsonCollections, bsonDocuments } from '../bson';
import { memoryCollections } from '../memory-collections';
import { cycles, reverseInPlace, reversed, reversing, stable } from './reordering';

type Fields = Record<string, unknown>;
interface Nested {
  nested: Fields;
}
interface Listed {
  list: Fields[];
}
interface Stored {
  readonly db: AsyncDisposable;
  readonly rows: () => readonly unknown[];
}
type Open = (things: z.ZodType) => Promise<Stored>;

interface Memory {
  readonly driver: CollectionDriver;
  readonly collections: ReadonlyMap<string, readonly unknown[]>;
}

const collections = (memory: Memory): Open => {
  return async (things) => {
    const db = await openCollections(
      memory.driver,
      {},
      { database: 'app', collections: { things }, signal: new AbortController().signal },
    );
    return { db, rows: () => memory.collections.get('things') ?? [] };
  };
};

const published: Open = async (things) => {
  const { driver, collections: stored } = bsonDocuments();
  const db = await documentClient(driver, {}, { database: 'app', collections: { things } });
  return { db, rows: () => stored.get('things') ?? [] };
};

const client: [string, Open] = ['the document client', published];
const codecCollections: [string, Open] = [
  'the collections with a codec',
  async (things) => collections(bsonCollections())(things),
];
const plainCollections: [string, Open] = [
  'the collections without a codec',
  async (things) => collections(memoryCollections(true, true))(things),
];
const withCodec = [client, codecCollections];
const internal = [codecCollections, plainCollections];
const every = [client, ...internal];

const nested = () => ({ a: 1, b: 2 });

/** Each validation turns the keys of a nested document around. */
const reordering: [string, z.ZodType, () => Fields][] = [
  [
    'answering another',
    z.custom<Nested>().transform((v) => ({ ...v, nested: reversed(v.nested) })),
    () => ({ nested: nested() }),
  ],
  [
    'writing into it',
    z.custom<Nested>().superRefine((v) => {
      reverseInPlace(v.nested);
    }),
    () => ({ nested: nested() }),
  ],
  [
    'inside an array',
    z.custom<Listed>().transform((v) => ({ ...v, list: v.list.map(reversed) })),
    () => ({ list: [nested()] }),
  ],
  [
    'writing inside an array',
    z.custom<Listed>().superRefine((v) => v.list.forEach(reverseInPlace)),
    () => ({ list: [nested()] }),
  ],
];

describe.each(every)('the order of nested keys for %s', (_route, open) => {
  it.each(reordering)('refuses a schema that changes it %s', async (_name, things, made) => {
    const { db, rows } = await open(things);
    await using _ = db;
    await expect(Promise.resolve(misuse(db, 'insert', 'things', made()))).rejects.toThrow(
      'has to describe the stored document',
    );
    expect(rows()).toHaveLength(0);
  });

  it('accepts a schema that orders them the same every time, and moves top-level keys', async () => {
    // The schema order differs from the input at both levels, and the `_id` is stripped.
    const things = z.object({
      n: z.number(),
      nested: z.object({ a: z.number(), b: z.number() }),
    });
    const { db, rows } = await open(things);
    await using _ = db;
    await misuse(db, 'insert', 'things', { nested: { b: 2, a: 1 }, n: 1 });
    expect(rows()).toHaveLength(1);
    expect(JSON.stringify(rows()[0])).toContain('"nested":{"a":1,"b":2}');
  });

  it('accepts a schema that turns the top-level keys around', async () => {
    const { db, rows } = await open(z.custom<Fields>().transform(reversed));
    await using _ = db;
    await misuse(db, 'insert', 'things', { n: 1, m: 2 });
    expect(rows()).toHaveLength(1);
  });
});

/** Counts up only once BSON gave the bytes back. */
interface Blobbed {
  n: number;
  blob: unknown;
}
const later: [string, z.ZodType][] = [
  [
    'answering another',
    z.custom<Blobbed>().transform((v) => (v.blob instanceof Binary ? { ...v, n: v.n + 1 } : v)),
  ],
  [
    'writing into it',
    z.custom<Blobbed>().superRefine((v) => {
      if (v.blob instanceof Binary) v.n += 1;
    }),
  ],
];

describe.each(withCodec)(
  'a schema that reads the stored form as another document, %s',
  (_r, open) => {
    it.each(later)('is refused before writing when %s', async (_name, things) => {
      const { db, rows } = await open(things);
      await using _ = db;
      await expect(
        Promise.resolve(misuse(db, 'insert', 'things', { n: 1, blob: Buffer.from('a') })),
      ).rejects.toThrow('has to describe the stored document');
      expect(rows()).toHaveLength(0);
    });

    it('is accepted when both forms are stored the same, subtype included', async () => {
      const things = z.object({
        blob: z
          .union([z.instanceof(Buffer), z.instanceof(Binary)])
          .transform((v) => (v instanceof Binary ? Buffer.from(v.buffer) : v)),
        kept: z.custom<Binary>((v) => v instanceof Binary && v.sub_type === 5),
      });
      const { db, rows } = await open(things);
      await using _ = db;
      const kept = new Binary(Buffer.from('b'), 5);
      await misuse(db, 'insert', 'things', { blob: Buffer.from('a'), kept });
      expect(rows()).toMatchObject([{ kept }]);
    });
  },
);

const shared = () => {
  const memory = new SharedArrayBuffer(4);
  new Uint8Array(memory).set([1, 2, 3, 4]);
  return memory;
};

// The snapshot holds its own shared memory: equal bytes in another one have to count as equal.
describe('shared memory that no validation writes into', () => {
  it.each([
    ['on its own', shared],
    ['under a Uint8Array', () => new Uint8Array(shared(), 1, 2)],
    ['under a DataView', () => new DataView(shared(), 1, 2)],
  ])('is accepted %s', async (_name, made) => {
    const { db, rows } = await collections(memoryCollections(true, true))(z.custom<Fields>());
    await using _ = db;
    await misuse(db, 'insert', 'things', { value: made() });
    expect(rows()).toHaveLength(1);
  });
});

describe.each(internal)('the order inside maps and classes for %s', (_route, open) => {
  it.each(reversing)('refuses a schema that %s', async (_name, things, made) => {
    const { db, rows } = await open(things);
    await using _ = db;
    await expect(Promise.resolve(misuse(db, 'insert', 'things', made()))).rejects.toThrow(
      'has to describe the stored document',
    );
    expect(rows()).toHaveLength(0);
  });
});

// The client validates what the database reads back, which holds no map or class of the schema.
describe('the order inside maps and classes for the document client', () => {
  it.each(reversing)('keeps the first order of a schema that %s', async (_name, things, made) => {
    const { db, rows } = await published(things);
    await using _ = db;
    await misuse(db, 'insert', 'things', made());
    expect(JSON.stringify(rows())).toContain(JSON.stringify(made()).slice(1, -1));
  });
});

describe.each(every)('a stable map or class for %s', (_route, open) => {
  it.each(stable)('is accepted when the schema %s', async (_name, things, made) => {
    const { db, rows } = await open(things);
    await using _ = db;
    await misuse(db, 'insert', 'things', made());
    expect(rows()).toHaveLength(1);
  });
});

class NamedMap extends Map<string, number> {}

const scanned = () => {
  const pattern = /a/g;
  pattern.lastIndex = 1;
  return pattern;
};

const mark = Symbol('mark');

describe('stable values normalized by structuredClone', () => {
  it.each([
    ['a map subclass', () => new NamedMap([['a', 1]])],
    ['a boxed number', (): unknown => Object(1)],
    ['a pattern with a position', scanned],
  ])('accepts %s', async (_name, made) => {
    const { db, rows } = await collections(memoryCollections(true, true))(z.custom<Fields>());
    await using _ = db;
    await misuse(db, 'insert', 'things', { value: made() });
    expect(rows()).toHaveLength(1);
  });

  it.each([
    [
      'replaces a boxed number',
      z.custom<{ value: unknown }>().superRefine((v) => {
        v.value = Object(Number(v.value) + 1);
      }),
      (): unknown => Object(1),
    ],
    [
      // `structuredClone` drops symbol keys.
      'writes into a symbol of the identity',
      z.custom<{ _id?: object }>().superRefine(({ _id }) => {
        if (_id) Reflect.set(_id, mark, true);
      }),
      (): unknown => 1,
    ],
    [
      'reorders a map subclass',
      z.custom<{ value: NamedMap }>().superRefine(({ value }) => {
        const entries = [...value].toReversed();
        value.clear();
        for (const [key, item] of entries) value.set(key, item);
      }),
      () =>
        new NamedMap([
          ['a', 1],
          ['b', 2],
        ]),
    ],
  ])('rejects a schema that %s', async (_name, things, made) => {
    const { db, rows } = await collections(memoryCollections(true, true))(things);
    await using _ = db;
    await expect(
      Promise.resolve(misuse(db, 'insert', 'things', { value: made() })),
    ).rejects.toThrow('has to describe the stored document');
    expect(rows()).toHaveLength(0);
  });
});

/** Gives its entries backwards to whoever asks for them by name, as a codec does. */
class Backwards extends Map<string, number> {
  override entries() {
    return new Map([...this].toReversed()).entries();
  }
}

type Twins = Map<object, number>;

// Two keys that are equal by value, which a comparison of maps can pair either way.
const twins = (): Twins =>
  new Map([
    [{ x: 1 }, 1],
    [{ x: 1 }, 2],
  ]);

const backwards = () =>
  new Backwards([
    ['a', 1],
    ['b', 2],
  ]);

describe('map entries compared by position', () => {
  it.each([
    [
      'reverses the entries',
      z.custom<{ value: Twins }>().superRefine(({ value }) => {
        const entries = [...value].toReversed();
        value.clear();
        for (const [key, item] of entries) value.set(key, item);
      }),
      twins,
    ],
    [
      'swaps the values of the same keys',
      z.custom<{ value: Twins }>().transform(({ value }) => {
        const values = [...value.values()].toReversed();
        return { value: new Map([...value.keys()].map((key, index) => [key, values[index]])) };
      }),
      twins,
    ],
    [
      'changes the class of a map',
      z.custom<{ value: Map<string, number> }>().transform(({ value }) => {
        const other: typeof Map<string, number> =
          Object.getPrototypeOf(value) === Backwards.prototype ? Map : Backwards;
        return { value: new other(value) };
      }),
      backwards,
    ],
    [
      'changes a symbol field',
      z.custom<{ value: object }>().transform(({ value }) => ({
        value: { [mark]: Reflect.get(value, mark) !== true },
      })),
      () => ({}),
    ],
  ])('rejects a schema that %s', async (_name, things, made) => {
    const { db, rows } = await collections(memoryCollections(true, true))(things);
    await using _ = db;
    await expect(
      Promise.resolve(misuse(db, 'insert', 'things', { value: made() })),
    ).rejects.toThrow('has to describe the stored document');
    expect(rows()).toHaveLength(0);
  });

  it.each([
    ['alike keys left in place', z.custom<Fields>(), twins],
    [
      'a new copy of alike keys',
      z.custom<{ value: Twins }>().transform(({ value }) => ({
        value: new Map([...value].map(([key, item]) => [{ ...key }, item])),
      })),
      twins,
    ],
    ['an overridden entries()', z.custom<Fields>(), backwards],
    [
      'a new copy with an overridden entries()',
      z.custom<{ value: Backwards }>().transform(({ value }) => ({ value: new Backwards(value) })),
      backwards,
    ],
  ])('accepts %s', async (_name, things, made) => {
    const { db, rows } = await collections(memoryCollections(true, true))(things);
    await using _ = db;
    await misuse(db, 'insert', 'things', { value: made() });
    expect(rows()).toHaveLength(1);
  });
});

type Linked = Map<string, unknown>;

/** A map that links back to itself. */
const looped = () => {
  const map: Linked = new Map();
  return map.set('back', map);
};

/** Two maps that link back to each other, which unroll like one that links to itself. */
const paired = () => {
  const map: Linked = new Map();
  return map.set('back', new Map([['back', map]]));
};

/** A schema that answers `other(value)` for a map that links to itself, or else such a map. */
const relinking = (other: (value: Linked) => Linked) =>
  z.custom<{ value: Linked }>().transform(({ value }) => ({
    value: value.get('back') === value ? other(value) : looped(),
  }));

describe('maps in cycles', () => {
  it.each([
    ['one map for two', relinking(paired), paired],
    ['two maps for one', relinking(paired), looped],
    ['a map that links into what it had', relinking((v) => new Map([['back', v]])), paired],
  ])('rejects a schema that answers %s', async (_name, things, made) => {
    const { db, rows } = await collections(memoryCollections(true, true))(things);
    await using _ = db;
    await expect(
      Promise.resolve(misuse(db, 'insert', 'things', { value: made() })),
    ).rejects.toThrow('has to describe the stored document');
    expect(rows()).toHaveLength(0);
  });

  it.each([
    ['a new map that links to itself', relinking(looped), looped],
    [
      'two new maps that link to each other',
      z.custom<Fields>().transform(() => ({ value: paired() })),
      looped,
    ],
    [
      'an equal object shared or not, outside a cycle',
      z.custom<{ value: object[] }>().transform(({ value }) => {
        const item = { x: 1 };
        return { value: value[0] === value[1] ? [item, { ...item }] : [item, item] };
      }),
      () => [{ x: 1 }, { x: 1 }],
    ],
  ])('accepts %s', async (_name, things, made) => {
    const { db, rows } = await collections(memoryCollections(true, true))(things);
    await using _ = db;
    await misuse(db, 'insert', 'things', { value: made() });
    expect(rows()).toHaveLength(1);
  });
});

it('ends the comparison of a map and a class instance in a cycle', async () => {
  const [, open] = plainCollections;
  const { db, rows } = await open(z.custom<Fields>());
  await using _ = db;
  await misuse(db, 'insert', 'things', cycles());
  expect(rows()).toHaveLength(1);
});
