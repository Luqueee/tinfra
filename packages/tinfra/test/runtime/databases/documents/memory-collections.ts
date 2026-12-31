import { isDeepStrictEqual } from 'node:util';
import type { CollectionDriver } from '../../../../src/runtime/databases/documents/driver';

/** An identity of its own kind, spelled like a string and equal to none. */
export class MemoryId {
  constructor(readonly value: string) {}
  toString() {
    return this.value;
  }
}

type Stored = Readonly<Record<string, unknown>>;

const matches = (item: Stored, filter: Stored) =>
  Object.entries(filter).every(([key, value]) => isDeepStrictEqual(item[key] ?? null, value));

const byId = (a: Stored, b: Stored) => (String(a['_id']) < String(b['_id']) ? -1 : 1);

const select = (collections: ReadonlyMap<string, Stored[]>, name: string, filter: Stored) =>
  (collections.get(name) ?? []).filter((item) => matches(item, filter));

/** A collection driver over arrays: the second implementation that proves the port. */
export function memoryCollections<Identity extends boolean, Ordered extends boolean>(
  identity: Identity,
  ordered: Ordered,
) {
  const collections = new Map<string, Stored[]>();
  const log = { closes: 0, finds: 0, inserts: 0 };
  let identities = 0;
  const driver: CollectionDriver<MemoryId, Identity, Ordered> = {
    identity,
    ordered,
    async connect(_outputs, { signal }) {
      signal.throwIfAborted();
      let open = true;
      return {
        identifies: (value): value is MemoryId => value instanceof MemoryId,
        newIdentity: () => new MemoryId(`id-${String((identities += 1)).padStart(4, '0')}`),
        async find(name, filter, limit) {
          log.finds += 1;
          const found = select(collections, name, filter);
          return (ordered ? found.toSorted(byId) : found).slice(0, limit);
        },
        count: async (name, filter) => select(collections, name, filter).length,
        async insert(name, document) {
          log.inserts += 1;
          if (select(collections, name, { _id: document['_id'] }).length)
            throw new Error('duplicate _id');
          const stored = { ...document };
          collections.set(name, [...(collections.get(name) ?? []), stored]);
          return { ...stored };
        },
        async [Symbol.asyncDispose]() {
          if (!open) return;
          open = false;
          log.closes += 1;
        },
      };
    },
  };
  return { driver, log, collections };
}

/** The same collections for a technology whose generated identities are scalars. */
export function generating<Id extends string | number>(newIdentity: () => Id) {
  const { driver } = memoryCollections(true, true);
  const scalar: CollectionDriver<Id> = {
    identity: true,
    ordered: true,
    async connect(outputs, options) {
      const connection = await driver.connect(outputs, options);
      return { ...connection, identifies: (_value): _value is Id => false, newIdentity };
    },
  };
  return scalar;
}
