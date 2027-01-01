import type { StandardSchemaV1 } from '@standard-schema/spec';
import { describe, expect, it } from 'vitest';
import { relationalClient } from '../../../../src/runtime/databases/relational/tables';
import type { SqlDriver, SqlRows } from '../../../../src/runtime/databases/relational/sql';
import type { SqlValue } from '../../../../src/runtime/databases/relational/sql';
import { memoryDriver } from './memory-driver';

type Answer = (values: readonly SqlValue[]) => Promise<readonly unknown[]>;

/** The memory driver with a SQL capability that records statements and answers what it is told. */
function sqlDriver<Rows extends SqlRows>(sqlRows: Rows, answer: Answer) {
  const { driver, log } = memoryDriver({}, {});
  const statements: { text: readonly string[]; values: readonly SqlValue[] }[] = [];
  const sql: SqlDriver<Rows> = {
    sqlRows,
    async connect(outputs, options) {
      const connection = await driver.connect(outputs, options);
      return {
        ...connection,
        sql(text, values) {
          statements.push({ text, values });
          return answer(values);
        },
      };
    },
  };
  return { driver: sql, statements, log };
}

async function open<Rows extends SqlRows>(
  rows: Rows,
  answer: Answer | readonly unknown[],
  signal = new AbortController().signal,
) {
  const fake = sqlDriver(rows, typeof answer === 'function' ? answer : async () => answer);
  return { ...fake, db: await relationalClient(fake.driver, {}, { signal }) };
}

interface Total {
  readonly total: number;
}

/** A schema that is asynchronous and transforms: the total in cents becomes euros. */
const euros = (seen: unknown[] = []): StandardSchemaV1<unknown, Total> => ({
  '~standard': {
    version: 1 as const,
    vendor: 'test',
    async validate(value: unknown) {
      seen.push(value);
      const total: unknown = Reflect.get(Object(value), 'total');
      return typeof total === 'number'
        ? { value: { total: total / 100 } }
        : { issues: [{ message: `not a number: ${String(total)}`, path: ['total'] }] };
    },
  },
});

const never = () => new Promise<readonly unknown[]>(() => {});

describe('the sql tag', () => {
  it('sends the pieces and the values apart, hostile text included', async () => {
    const { db, statements } = await open('named', []);
    await using _ = db;
    const hostile = `'; DROP TABLE users; --`;
    const at = new Date(0);
    const bytes = new Uint8Array([0]);
    await db.sql`SELECT ${hostile}, ${null}, ${at}, ${bytes}, ${'9223372036854775807'}, ${true}`;
    expect(statements).toEqual([
      {
        text: ['SELECT ', ', ', ', ', ', ', ', ', ', ', ''],
        values: [hostile, null, at, bytes, '9223372036854775807', true],
      },
    ]);
  });

  it('validates every row, keeping the output of an asynchronous schema', async () => {
    const seen: unknown[] = [];
    const { db } = await open('named', [{ total: 100 }, { total: 250 }]);
    await using _ = db;
    expect(await db.sql(euros(seen))`SELECT total`).toEqual([{ total: 1 }, { total: 2.5 }]);
    expect(seen).toHaveLength(2);
    expect(await db.sql`SELECT total`).toEqual([{ total: 100 }, { total: 250 }]);
  });

  it('names the row and the field that do not match, never the value, and gives no rows', async () => {
    const { db } = await open('named', [{ total: 1 }, { total: 'secret' }]);
    await using _ = db;
    const read = db.sql(euros())`SELECT total`;
    await expect(read).rejects.toThrow('Row 2 does not match its schema at total');
    await expect(read).rejects.not.toThrow('secret');
  });

  it('keeps the value out of the message of a schema that throws', async () => {
    const { db } = await open('named', [{ total: 1 }]);
    await using _ = db;
    const schema: StandardSchemaV1 = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: () => Promise.reject(new Error('secret')),
      },
    };
    const read = db.sql(schema)`SELECT total`;
    await expect(read).rejects.toThrow('The schema failed while validating Row 1');
    await expect(read).rejects.not.toThrow('secret');
  });
});

describe('the guards of the sql tag', () => {
  it('counts the returned rows before it validates the one of sql.one', async () => {
    const seen: unknown[] = [];
    await using none = (await open('named', [])).db;
    await using two = (await open('named', [{ total: 1 }, { total: 2 }])).db;
    await using one = (await open('named', [{ total: 500 }])).db;
    await expect(none.sql.one`SELECT 1`).rejects.toMatchObject({ code: 'no_match' });
    await expect(two.sql.one(euros(seen))`SELECT 1`).rejects.toMatchObject({
      code: 'multiple_matches',
    });
    expect(seen).toEqual([]);
    expect(await one.sql.one(euros())`SELECT 1`).toEqual({ total: 5 });
    expect(await one.sql.one`SELECT 1`).toEqual({ total: 500 });
  });

  it('refuses a row without names from a driver that promises them, and only from it', async () => {
    for (const row of [[1], 1, null]) {
      await using named = (await open('named', [row])).db;
      await using unknown = (await open('unknown', [row])).db;
      await expect(named.sql`SELECT 1`).rejects.toThrow('Row 1 of the statement is not an');
      expect(await unknown.sql`SELECT 1`).toEqual([row]);
    }
  });

  it.each([undefined, {}, ['a'], 1n, Number.NaN, Number.POSITIVE_INFINITY, new Date('no')])(
    'refuses the parameter %s before it sends anything',
    async (value) => {
      const { db, statements } = await open('named', []);
      await using _ = db;
      const template = Object.assign(['SELECT ', ''], { raw: ['SELECT ', ''] });
      const call: unknown = Reflect.apply(db.sql, undefined, [template, value]);
      await expect(call).rejects.toThrow('Parameter 1');
      expect(statements).toEqual([]);
    },
  );

  it('shares the connection of the client and reads no catalog', async () => {
    const schema = {
      events: { columns: { kind: { type: 'string', nullable: false } }, primaryKey: [] },
    } as const;
    const fake = sqlDriver('named', async () => []);
    let catalogs = 0;
    const driver: SqlDriver<'named'> = {
      sqlRows: 'named',
      async connect(outputs, options) {
        const connection = await fake.driver.connect(outputs, options);
        return { ...connection, catalog: async () => (catalogs++, schema) };
      },
    };
    await using db = await relationalClient(
      driver,
      {},
      { schema, signal: new AbortController().signal },
    );
    await db.sql`SELECT 1`;
    await db.count('events');
    await db.sql`SELECT 2`;
    expect(fake.log.connects).toBe(1);
    expect(catalogs).toBe(0);
  });

  it('is a template tag only: a string is not a statement', async () => {
    const { db, statements } = await open('named', []);
    await using _ = db;
    const call: unknown = Reflect.apply(db.sql, undefined, ['SELECT 1']);
    await expect(call).rejects.toThrow('template tag');
    expect(statements).toEqual([]);
  });

  it('rejects a statement in flight on cancellation and on disposal, and afterwards', async () => {
    const controller = new AbortController();
    const cancelled = await open('named', never, controller.signal);
    const waiting = cancelled.db.sql`SELECT sleep`;
    controller.abort(new Error('stop'));
    await expect(waiting).rejects.toThrow('stop');
    await expect(cancelled.db.sql`SELECT 1`).rejects.toThrow('stop');
    await expect.poll(() => cancelled.log.closes).toBe(1);

    const disposed = await open('named', never);
    const pending = disposed.db.sql(euros())`SELECT sleep`;
    const closing = disposed.db[Symbol.asyncDispose]();
    await expect(pending).rejects.toThrow('The database client is closed');
    await closing;
    await expect(disposed.db.sql`SELECT 1`).rejects.toThrow('The database client is closed');
    expect(disposed.statements).toHaveLength(1);
  });

  it('keeps the failure of the database as the cause of a failed statement', async () => {
    const failure = new Error('syntax error');
    const { db } = await open('named', () => Promise.reject(failure));
    await using _ = db;
    await expect(db.sql`SELEC`).rejects.toMatchObject({ message: 'syntax error', cause: failure });
  });
});
