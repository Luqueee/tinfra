import { deepStrictEqual, ok, rejects } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { DocumentConnection, DocumentDriver } from './driver';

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
