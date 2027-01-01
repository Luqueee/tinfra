import { deepStrictEqual, ok, rejects } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { DocumentConnection, DocumentDriver } from './driver';
import { storedFormCheck } from './stored-conformance';
import { isScalarId } from './validation';

/** What the database under test needs. */
export interface DocumentConformanceOptions {
  /** The outputs of the running server, such as `url`. */
  readonly outputs: Readonly<Record<string, string>>;
  /** A database the suite may write to; every collection it creates starts with `prefix`. */
  readonly database: string;
  /** Start of the collection names the suite uses; the suite does not remove them, so use a throwaway server. */
  readonly prefix: string;
}

/** One check of the conformance suite. */
export interface DocumentConformanceCheck {
  readonly name: string;
  /** Rejects when the driver breaks the contract. */
  run(): Promise<void>;
}

const check = (name: string, run: DocumentConformanceCheck['run']) => ({ name, run });

const lifecycle = (driver: DocumentDriver, options: DocumentConformanceOptions) => {
  const connect = (signal: AbortSignal) =>
    driver.connect(options.outputs, { database: options.database, signal });
  return [
    check('refuses to connect once cancelled', () => rejects(connect(AbortSignal.abort()))),
    check('closes a connection twice without failing', async () => {
      const connection = await connect(new AbortController().signal);
      await connection[Symbol.asyncDispose]();
      await connection[Symbol.asyncDispose]();
    }),
  ];
};

async function opened<Id>(
  driver: DocumentDriver<Id>,
  options: DocumentConformanceOptions,
  use: (connection: DocumentConnection<Id>, collection: string) => Promise<void>,
) {
  await using connection = await driver.connect(options.outputs, {
    database: options.database,
    signal: new AbortController().signal,
  });
  await use(connection, `${options.prefix}${randomUUID().replaceAll('-', '')}`);
}

const identities = <Id>(driver: DocumentDriver<Id>, options: DocumentConformanceOptions) => [
  check('gives new identities that it recognizes and finds again, each only its own', () =>
    opened(driver, options, async (connection, collection) => {
      const [first, second] = [connection.newIdentity(), connection.newIdentity()];
      if (!isScalarId(first))
        ok(connection.identifies(first) && !connection.identifies(String(first)));
      const spelled = String(first) === first ? `${String(first)}-text` : String(first);
      for (const [_id, n] of [
        [first, 1],
        [second, 2],
        [spelled, 3],
      ])
        await connection.insert(collection, { _id, n });
      const found = async (_id: Id | string) =>
        (await connection.find(collection, { _id }, undefined)).map((item) => item['n']);
      deepStrictEqual(await found(first), [1]);
      deepStrictEqual(await found(second), [2]);
      deepStrictEqual(await found(spelled), [3]);
      const [stored] = await connection.find(collection, { _id: first }, 1);
      deepStrictEqual(stored?.['_id'], first);
    }),
  ),
];

const ordering = <Id>(driver: DocumentDriver<Id>, options: DocumentConformanceOptions) => [
  check('orders every match by _id before it limits', () =>
    opened(driver, options, async (connection, collection) => {
      for (const id of ['b', 'c', 'a'])
        await connection.insert(collection, { _id: id, same: true });
      const ids = async (limit: number | undefined) =>
        (await connection.find(collection, { same: true }, limit)).map((item) => item['_id']);
      deepStrictEqual(await ids(undefined), ['a', 'b', 'c']);
      deepStrictEqual(await ids(2), ['a', 'b']);
    }),
  ),
];

const documents = <Id>(driver: DocumentDriver<Id>, options: DocumentConformanceOptions) => [
  check('stores a document under its _id and gives it back as stored', () =>
    opened(driver, options, async (connection, collection) => {
      const given = { _id: 'bot-1', at: new Date(1), nested: { list: [1, 'two', null] } };
      deepStrictEqual(await connection.insert(collection, given), given);
      deepStrictEqual(given, { _id: 'bot-1', at: new Date(1), nested: { list: [1, 'two', null] } });
      deepStrictEqual(await connection.find(collection, { _id: 'bot-1' }, undefined), [given]);
      await rejects(connection.insert(collection, given));
    }),
  ),
  storedFormCheck((use) => opened(driver, options, use)),
  check('filters by equality: an array that holds a value is not equal to it', () =>
    opened(driver, options, async (connection, collection) => {
      await connection.insert(collection, { _id: '1', tag: 'x', on: true, gone: null });
      await connection.insert(collection, { _id: '2', tag: ['x'], on: false });
      const count = (filter: Parameters<typeof connection.count>[1]) =>
        connection.count(collection, filter);
      deepStrictEqual(await count({ tag: 'x' }), 1);
      deepStrictEqual(await count({ tag: 'x', on: false }), 0);
      deepStrictEqual(await count({ gone: null }), 2);
      deepStrictEqual(await count({}), 2);
    }),
  ),
  check('reads an unknown collection as empty', () =>
    opened(driver, options, async (connection, collection) => {
      deepStrictEqual(await connection.find(collection, {}, undefined), []);
      deepStrictEqual(await connection.count(collection, {}), 0);
    }),
  ),
];

/**
 * The checks every {@link DocumentDriver} must pass, with those of identity and of order for a
 * driver that declares them.
 */
export function runDocumentDriverConformance<Id>(
  driver: DocumentDriver<Id>,
  options: DocumentConformanceOptions,
): readonly DocumentConformanceCheck[] {
  return [
    ...documents(driver, options),
    ...(driver.identity ? identities(driver, options) : []),
    ...(driver.ordered ? ordering(driver, options) : []),
    ...lifecycle(driver, options),
  ];
}
