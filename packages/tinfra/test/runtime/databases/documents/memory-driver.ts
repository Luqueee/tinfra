import type { Document, DocumentFilter } from '../../../../src/protocols';
import type { DocumentConnection, DocumentDriver } from '../../../../src/runtime';

const matches = (item: Document, filter: DocumentFilter) =>
  Object.entries(filter).every(([key, value]) => (item[key] ?? null) === value);

/** A driver over arrays: the second implementation that proves the document port. */
export function memoryDocumentDriver() {
  const collections = new Map<string, Document[]>();
  const log = { connects: 0, closes: 0, failWith: undefined as Error | undefined };
  const driver: DocumentDriver = {
    async connect(_outputs, { signal }) {
      signal.throwIfAborted();
      if (log.failWith) throw log.failWith;
      log.connects += 1;
      let open = true;
      const connection: DocumentConnection = {
        async find(name, filter, limit) {
          const found = (collections.get(name) ?? []).filter((item) => matches(item, filter));
          return limit === undefined ? found : found.slice(0, limit);
        },
        count: async (name, filter) =>
          (collections.get(name) ?? []).filter((item) => matches(item, filter)).length,
        async insert(name, document) {
          const stored = { _id: String((collections.get(name)?.length ?? 0) + 1), ...document };
          collections.set(name, [...(collections.get(name) ?? []), stored]);
          return stored;
        },
        async [Symbol.asyncDispose]() {
          if (!open) return;
          open = false;
          log.closes += 1;
        },
      };
      return connection;
    },
  };
  return { driver, log, collections };
}
