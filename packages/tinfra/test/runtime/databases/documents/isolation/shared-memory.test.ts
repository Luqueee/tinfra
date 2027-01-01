import { Binary } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { documentClient } from '../../../../../src/runtime/databases/documents/collections';
import { bsonCollections } from '../bson';

type Given = Record<string, unknown>;

function bytesOf(value: unknown): Uint8Array {
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer || value instanceof SharedArrayBuffer)
    return new Uint8Array(value);
  throw new Error('Not a view or its memory');
}

interface Shape {
  readonly type: string;
  readonly offset: number;
  readonly size: number;
  readonly memory: Uint8Array;
  readonly shared: boolean;
}

/** Offset and size within the memory, which the copy has to keep. */
function shape(value: unknown): Shape {
  const buffer: unknown = ArrayBuffer.isView(value) ? value.buffer : value;
  if (typeof value !== 'object' || !value) throw new Error('Not an object');
  const prototype = Reflect.getPrototypeOf(value);
  return {
    type: `${Object.prototype.toString.call(value)} ${Object(prototype) === Tagged.prototype ? 'Tagged' : Buffer.isBuffer(value)}`,
    offset: ArrayBuffer.isView(value) ? value.byteOffset : 0,
    size: bytesOf(value).byteLength,
    memory: bytesOf(buffer).slice(),
    shared: buffer instanceof SharedArrayBuffer,
  };
}

const filled = <B extends ArrayBufferLike>(buffer: B) => {
  new Uint8Array(buffer).set([1, 2, 3, 4, 5, 6, 7, 8]);
  return buffer;
};

class Tagged extends Uint8Array<ArrayBufferLike> {}

const kinds: [string, (buffer: ArrayBufferLike) => unknown][] = [
  ['a Uint8Array', (buffer) => new Uint8Array(buffer, 2, 4)],
  ['a Uint16Array', (buffer) => new Uint16Array(buffer, 2, 2)],
  ['a Buffer', (buffer) => Buffer.from(buffer, 2, 4)],
  ['a DataView', (buffer) => new DataView(buffer, 2, 4)],
  ['a subclass of Uint8Array', (buffer) => new Tagged(buffer, 2, 4)],
  ['the memory itself', (buffer) => buffer],
];

const memories: [string, () => ArrayBufferLike][] = [
  ['shared', () => filled(new SharedArrayBuffer(8))],
  ['unshared', () => filled(new ArrayBuffer(8))],
];

/** Inserts through a client whose schema sees the document, writes into it and may reject it. */
async function inserted(document: Given, write: (given: Given) => void, rejects: boolean) {
  const { driver, collections } = bsonCollections();
  let calls = 0;
  const things = z.custom<Given>().superRefine((given, context) => {
    // The first call has the caller's document; the next one has what would be read back.
    if ((calls += 1) > 1) return;
    write(given);
    if (rejects) context.addIssue({ code: 'custom', message: 'no' });
  });
  const signal = new AbortController().signal;
  const options = { database: 'app', collections: { things }, signal };
  await using db = await documentClient(driver, {}, options);
  const insert = db.insert('things', document);
  if (rejects) await expect(insert).rejects.toThrow('does not match its schema');
  else await insert;
  return collections.get('things') ?? [];
}

describe.each(memories)('the %s memory of a document a schema writes into', (_name, memory) => {
  describe.each(kinds)('seen as %s', (_kind, view) => {
    it.each([true, false])('stays the caller’s when it rejects: %s', async (rejects) => {
      const value = view(memory());
      const before = shape(value);
      let seen: Shape | undefined;
      await inserted(
        { value },
        (given) => {
          seen = shape(given['value']);
          bytesOf(given['value']).fill(9);
        },
        rejects,
      );
      // A copy of an unshared `Buffer` has its own memory, at another offset.
      if (before.shared) expect(seen).toStrictEqual(before);
      expect(shape(value)).toStrictEqual(before);
    });
  });
});

describe('the shared memory that several fields of a document see', () => {
  it('is one copy for all of them', async () => {
    const memory = filled(new SharedArrayBuffer(8));
    const view = new Uint8Array(memory, 2, 4);
    let seen: unknown;
    await inserted(
      { memory, view, again: view, other: new DataView(memory, 3) },
      (given) => {
        const copy = given['view'];
        const other = given['other'];
        if (!(copy instanceof Uint8Array && other instanceof DataView)) return;
        copy[1] = 9;
        seen = [given['again'] === copy, copy.buffer === given['memory'], other.getUint8(0)];
      },
      true,
    );
    expect(seen).toStrictEqual([true, true, 9]);
    expect(view).toStrictEqual(new Uint8Array(filled(new ArrayBuffer(8)), 2, 4));
  });

  it('is stored as the schema left the copy', async () => {
    const value = new Uint8Array(filled(new SharedArrayBuffer(4 * 2)), 2, 4);
    const rows = await inserted({ value }, (given) => bytesOf(given['value']).fill(9), false);
    expect(rows[0]?.['value']).toStrictEqual(new Binary(Buffer.from([9, 9, 9, 9])));
    expect([...value]).toStrictEqual([3, 4, 5, 6]);
  });
});

/** Shared memory whose `slice` hands itself over. */
class Unsliced extends SharedArrayBuffer {
  override slice() {
    return this;
  }
}

/** A view that names another type and another place in its memory. */
class Posing extends Uint8Array<ArrayBufferLike> {}
Object.defineProperty(Posing.prototype, Symbol.toStringTag, { value: 'Float64Array' });
for (const key of ['buffer', 'byteOffset', 'length'])
  Object.defineProperty(Posing.prototype, key, { get: () => 0 });
Object.defineProperty(Posing.prototype, 'constructor', { value: Float64Array });

describe('shared memory that says something else about itself', () => {
  it.each([true, false])('stays the caller’s when the write is rejected: %s', async (rejects) => {
    const memory = filled(new Unsliced(8));
    const view = new Posing(memory, 2, 4);
    let seen: unknown;
    await inserted(
      { memory, view },
      (given) => {
        const { memory: bare, view: copy } = given;
        if (!(copy instanceof Posing && bare instanceof Unsliced)) return;
        const before = [...copy];
        copy.fill(9);
        // The fill shows in the copy of the memory: both fields still see the same one.
        seen = [before, [...new Uint8Array(bare)]];
      },
      rejects,
    );
    expect(seen).toStrictEqual([
      [3, 4, 5, 6],
      [1, 2, 9, 9, 9, 9, 7, 8],
    ]);
    expect([...new Uint8Array(memory)]).toStrictEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
