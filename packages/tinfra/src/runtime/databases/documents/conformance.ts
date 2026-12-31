import { deepStrictEqual, ok, rejects } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type {
  CollectionConnection,
  CollectionDriver,
  DocumentConnection,
  DocumentDriver,
} from './driver';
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

async function connected(
  driver: DocumentDriver,
  options: DocumentConformanceOptions,
  use: (connection: DocumentConnection, collection: string) => Promise<void>,
) {
  await using connection = await driver.connect(options.outputs, {
    database: options.database,
    signal: new AbortController().signal,
  });
  await use(connection, `${options.prefix}${randomUUID().replaceAll('-', '')}`);
}

const check = (name: string, run: DocumentConformanceCheck['run']) => ({ name, run });

function reads(driver: DocumentDriver, options: DocumentConformanceOptions) {
  return [
    check('stores a document and gives it back with a string _id when the database made it', () =>
      connected(driver, options, async (connection, collection) => {
        const stored = await connection.insert(collection, { name: 'Ana', age: 31 });
        deepStrictEqual({ ...stored, _id: undefined }, { _id: undefined, name: 'Ana', age: 31 });
        ok(typeof stored['_id'] === 'string' && stored['_id'].length > 0);
        deepStrictEqual(await connection.find(collection, {}, undefined), [stored]);
      }),
    ),
    check('keeps an _id the caller gave and does not change the document it was given', () =>
      connected(driver, options, async (connection, collection) => {
        const given = { _id: 'bot-1', nested: { list: [1, 'two', null], flag: true } };
        deepStrictEqual(await connection.insert(collection, given), given);
        deepStrictEqual(given, { _id: 'bot-1', nested: { list: [1, 'two', null], flag: true } });
        deepStrictEqual(await connection.find(collection, { _id: 'bot-1' }, undefined), [given]);
      }),
    ),
  ];
}

function queries(driver: DocumentDriver, options: DocumentConformanceOptions) {
  return [
    check('filters by equality on every field, with strings, numbers, booleans and null', () =>
      connected(driver, options, async (connection, collection) => {
        for (const item of [
          { name: 'a', n: 1, on: true, gone: null },
          { name: 'a', n: 2, on: false, gone: null },
          { name: 'b', n: 1, on: true, gone: 'x' },
        ])
          await connection.insert(collection, item);
        const names = async (filter: Parameters<DocumentConnection['count']>[1]) =>
          (await connection.find(collection, filter, undefined)).map(
            (item) => `${String(item['name'])}${String(item['n'])}`,
          );
        deepStrictEqual(await names({ name: 'a' }), ['a1', 'a2']);
        deepStrictEqual(await names({ name: 'a', n: 2 }), ['a2']);
        deepStrictEqual(await names({ on: true }), ['a1', 'b1']);
        deepStrictEqual(await names({ gone: null }), ['a1', 'a2']);
        deepStrictEqual(await names({ name: 'zzz' }), []);
        deepStrictEqual(await connection.count(collection, { n: 1 }), 2);
        deepStrictEqual(await connection.count(collection, {}), 3);
      }),
    ),
    check('orders by _id, limits, and finds a generated _id by its string', () =>
      connected(driver, options, async (connection, collection) => {
        const first = await connection.insert(collection, { n: 1 });
        await connection.insert(collection, { n: 2 });
        deepStrictEqual(
          (await connection.find(collection, {}, 1)).map((item) => item['n']),
          [1],
        );
        deepStrictEqual(
          await connection.find(collection, { _id: String(first['_id']) }, undefined),
          [first],
        );
      }),
    ),
    check('reads an unknown collection as empty', () =>
      connected(driver, options, async (connection, collection) => {
        deepStrictEqual(await connection.find(collection, {}, undefined), []);
        deepStrictEqual(await connection.count(collection, {}), 0);
      }),
    ),
  ];
}

/**
 * The checks every {@link DocumentDriver} must pass: insert and read back, a caller's `_id`,
 * equality filters of every kind, ordering and limit, unknown collections, a connection attempt
 * that is already cancelled, and a connection that closes twice.
 *
 * @param driver - The driver under test.
 * @param options - A running server, a database and a collection prefix the suite may use.
 * @returns Checks to run one by one from your test runner; they need the server in `options`.
 * @example
 * ```ts
 * for (const check of conformance.document(driver, { outputs, database: 'conf', prefix: 'tinfra_' }))
 *   it(check.name, () => check.run());
 * ```
 */
export function runDocumentDriverConformance(
  driver: DocumentDriver,
  options: DocumentConformanceOptions,
): readonly DocumentConformanceCheck[] {
  return [
    ...reads(driver, options),
    ...queries(driver, options),
    {
      name: 'refuses to connect once cancelled',
      run: () =>
        rejects(
          driver.connect(options.outputs, {
            database: options.database,
            signal: AbortSignal.abort(),
          }),
        ),
    },
    {
      name: 'closes a connection twice without failing',
      async run() {
        const connection = await driver.connect(options.outputs, {
          database: options.database,
          signal: new AbortController().signal,
        });
        await connection[Symbol.asyncDispose]();
        await connection[Symbol.asyncDispose]();
      },
    },
  ];
}

async function opened<Id>(
  driver: CollectionDriver<Id>,
  options: DocumentConformanceOptions,
  use: (connection: CollectionConnection<Id>, collection: string) => Promise<void>,
) {
  await using connection = await driver.connect(options.outputs, {
    database: options.database,
    signal: new AbortController().signal,
  });
  await use(connection, `${options.prefix}${randomUUID().replaceAll('-', '')}`);
}

const identities = <Id>(driver: CollectionDriver<Id>, options: DocumentConformanceOptions) => [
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

const ordering = <Id>(driver: CollectionDriver<Id>, options: DocumentConformanceOptions) => [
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

const documents = <Id>(driver: CollectionDriver<Id>, options: DocumentConformanceOptions) => [
  check('stores a document under its _id and gives it back as stored', () =>
    opened(driver, options, async (connection, collection) => {
      const given = { _id: 'bot-1', at: new Date(1), nested: { list: [1, 'two', null] } };
      deepStrictEqual(await connection.insert(collection, given), given);
      deepStrictEqual(given, { _id: 'bot-1', at: new Date(1), nested: { list: [1, 'two', null] } });
      deepStrictEqual(await connection.find(collection, { _id: 'bot-1' }, undefined), [given]);
      await rejects(connection.insert(collection, given));
    }),
  ),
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

const lifecycle = <Id>(driver: CollectionDriver<Id>, options: DocumentConformanceOptions) => [
  check('refuses to connect once cancelled', () =>
    rejects(
      driver.connect(options.outputs, {
        database: options.database,
        signal: AbortSignal.abort(),
      }),
    ),
  ),
  check('closes a connection twice without failing', () =>
    opened(driver, options, async (connection) => {
      await connection[Symbol.asyncDispose]();
    }),
  ),
];

/**
 * The checks every {@link CollectionDriver} must pass, with those of identity and of order for a
 * driver that declares them.
 */
export function runCollectionDriverConformance<Id>(
  driver: CollectionDriver<Id>,
  options: DocumentConformanceOptions,
): readonly DocumentConformanceCheck[] {
  return [
    ...documents(driver, options),
    ...(driver.identity ? identities(driver, options) : []),
    ...(driver.ordered ? ordering(driver, options) : []),
    ...lifecycle(driver, options),
  ];
}
