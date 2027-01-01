import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { documentClient } from '../../../../../src/runtime/databases/documents/collections';
import { cloned } from '../../../../../src/runtime/databases/documents/isolated';
import { bsonCollections } from '../bson';

type Given = Record<string, unknown>;

interface Changing {
  readonly document: Given;
  readonly change: (given: Given) => void;
}

const getter = (): Changing => {
  let n = 1;
  return {
    document: {
      nested: {
        get n() {
          return n;
        },
      },
    },
    change: () => (n = 2),
  };
};

const boxed = (): Changing => ({
  document: { n: new Number(1) },
  change: (given) => (given['n'] = new Number(2)),
});

function writeHeld(given: Given) {
  const holding = given['held'];
  if (!(holding instanceof Map) && !(holding instanceof Set)) return;
  for (const value of holding.values()) if (value instanceof Uint8Array) value[0] = 9;
}

/** Shared bytes that only a `Map` or a `Set` holds. */
const held = (container: (bytes: Uint8Array) => Map<unknown, unknown> | Set<unknown>) => () => {
  const bytes = new Uint8Array(new SharedArrayBuffer(2));
  return { document: { held: container(bytes) }, change: writeHeld };
};

const cases: [string, () => Changing][] = [
  ['what an enumerable getter gives', getter],
  ['a boxed Number', boxed],
  ['shared bytes in a Map', held((bytes) => new Map([['bytes', bytes]]))],
  ['shared bytes in a Set', held((bytes) => new Set([bytes]))],
];

/** Inserts through a collection whose schema may change something when it validates again. */
async function inserting({ document, change }: Changing, changes: boolean) {
  const { driver, collections } = bsonCollections();
  let calls = 0;
  const things = z.custom<Given>().superRefine((given) => {
    if ((calls += 1) === 2 && changes) change(given);
  });
  await using db = await documentClient(
    driver,
    {},
    { database: 'app', collections: { things }, signal: new AbortController().signal },
  );
  const insert = db.insert('things', document);
  if (changes) await expect(insert).rejects.toThrow('has to describe the stored document');
  else await insert;
  return collections.get('things') ?? [];
}

describe.each(cases)('the snapshot of %s', (_name, changing) => {
  it('refuses a change by the second validation and writes nothing', async () => {
    expect(await inserting(changing(), true)).toHaveLength(0);
  });

  it('accepts it unchanged', async () => {
    expect(await inserting(changing(), false)).toHaveLength(1);
  });
});

describe('the views over one buffer', () => {
  it('stay over one copy of it in the snapshot', () => {
    const memory = new ArrayBuffer(64 * 1024);
    const views = Array.from({ length: 64 }, (_, i) => new Uint8Array(memory, i * 1024, 1024));
    const copy = cloned(views);
    if (!Array.isArray(copy)) throw new Error('Not the views');
    const buffers = new Set<ArrayBufferLike>();
    const places = copy.map((view: unknown) => {
      if (!(view instanceof Uint8Array)) throw new Error('Not a Uint8Array');
      buffers.add(view.buffer);
      return [view.byteOffset, view.length];
    });
    expect(places).toStrictEqual(Array.from({ length: 64 }, (_, i) => [i * 1024, 1024]));
    expect(buffers.size).toBe(1);
    expect(buffers.has(memory)).toBe(false);
  });
});
