import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { openCollections } from '../../../../../src/runtime/databases/documents/collections';
import { bsonCollections } from '../bson';

type Given = Record<string, unknown>;

const views: [string, (memory: ArrayBufferLike) => Uint8Array][] = [
  ['a Uint8Array', (memory) => new Uint8Array(memory)],
  ['a Buffer', (memory) => Buffer.from(memory)],
];

const memories: [string, () => ArrayBufferLike][] = [
  ['shared', () => new SharedArrayBuffer(2)],
  ['unshared', () => new ArrayBuffer(2)],
];

describe.each(memories)(
  'a schema that writes %s bytes when it validates again',
  (_name, memory) => {
    it.each(views)('is refused before writing, seen as %s', async (_kind, view) => {
      const { driver, collections } = bsonCollections();
      let calls = 0;
      const things = z.custom<Given>().superRefine((given) => {
        const value = given['value'];
        // The second call is the check that validating the candidate again leaves it as it is.
        if ((calls += 1) === 2 && value instanceof Uint8Array) value[0] = 9;
      });
      await using db = await openCollections(
        driver,
        {},
        { database: 'app', collections: { things }, signal: new AbortController().signal },
      );
      await expect(db.insert('things', { value: view(memory()) })).rejects.toThrow(
        'has to describe the stored document',
      );
      expect(collections.get('things') ?? []).toHaveLength(0);
    });
  },
);
