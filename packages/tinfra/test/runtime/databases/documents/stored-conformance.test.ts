import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { runDocumentDriverConformance } from '../../../../src/runtime/databases/documents/conformance';
import type { Document, DocumentDriver } from '../../../../src/runtime/databases/documents/driver';
import { isolated } from '../../../../src/runtime/databases/documents/isolated';
import { bsonCollections, bsonThings } from './bson';
import { memoryCollections } from './memory-collections';

const options = { outputs: {}, database: 'app', prefix: 'conf_' };

/** The memory collections with this form of a document. */
function showing(stored: (document: Document) => Document) {
  const memory = memoryCollections(true, true);
  const driver: DocumentDriver = {
    identity: true,
    ordered: true,
    async connect(outputs, settings) {
      return { ...(await memory.driver.connect(outputs, settings)), stored };
    },
  };
  return { ...memory, driver };
}

function storedCheck(driver: DocumentDriver) {
  const found = runDocumentDriverConformance(driver, options).find(({ name }) =>
    name.startsWith('gives the stored form'),
  );
  if (!found) throw new Error('The suite has no check of the stored form');
  return found;
}

describe('the conformance of a stored form', () => {
  it('passes a driver whose form is what it reads', async () => {
    await storedCheck(bsonCollections().driver).run();
  });

  it.each<[string, string, (document: Document) => Document]>([
    ['shares what it will write', 'shares a value', (document) => document],
    [
      'shares a value deeper down',
      'shares a value',
      // A new `nested` that still holds the same list.
      (document) => ({
        ...document,
        nested: Object.assign({}, document['nested']),
      }),
    ],
    [
      'writes under another _id than it showed',
      'viewed',
      (document) => ({ ...structuredClone(document), _id: 'viewed' }),
    ],
  ])('fails a driver whose view %s', async (_name, message, stored) => {
    await expect(storedCheck(showing(stored).driver).run()).rejects.toThrow(message);
  });
});

describe('a stored form that boxes a primitive', () => {
  it.each([1, 'a', true, 1n])('is given to the schema as a whole value: %s', async (value) => {
    const boxing = showing((document) => {
      const boxed: unknown = Object(document['value']);
      return structuredClone({ ...document, value: boxed });
    });
    const { db, rows } = await bsonThings(z.custom<Document>(), boxing);
    await using _ = db;
    await db.insert('things', { _id: 'a', value });
    expect(rows()).toStrictEqual([{ _id: 'a', value }]);
  });

  it('is copied with its class and its fields, sharing none of them', () => {
    class Labelled extends Number {}
    const given = Object.assign(new Labelled(1), { tags: ['a'] });
    const copy = isolated(given);
    if (!(copy instanceof Labelled && 'tags' in copy && Array.isArray(copy.tags)))
      throw new Error('Not a copy of its class');
    expect(copy.valueOf()).toBe(1);
    copy.tags.push('b');
    expect(given.tags).toStrictEqual(['a']);
  });
});
