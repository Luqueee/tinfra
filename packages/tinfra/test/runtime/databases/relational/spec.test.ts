import { expect, it } from 'vitest';
import { drain, gate } from '../support';
import { ConstraintViolation } from '../../../../src/protocols';
import { defineRelationalDriver, drivers } from '../../../../src/runtime';
import type { Dialect, RelationalDriverSpec } from '../../../../src/runtime';
import type { SqlQuery } from '../../../../src/protocols';

const numbered: Dialect = { quote: (n) => `"${n}"`, placeholder: (i) => `$${i}` };
const question: Dialect = { quote: (n) => `\`${n}\``, placeholder: () => '?' };
const signal = () => new AbortController().signal;

function fake(dialect: Dialect, reply: (query: SqlQuery) => unknown[] | Error = () => []) {
  const log = { queries: [] as SqlQuery[], closes: 0 };
  const spec: RelationalDriverSpec<null> = {
    name: 'fake',
    dialect,
    connect: async () => null,
    close: async () => {
      log.closes += 1;
    },
    query: async (_c, query) => {
      log.queries.push(query);
      const result = reply(query);
      if (result instanceof Error) throw result;
      return result;
    },
    catalog: async () => ({}),
    constraint: (error) =>
      error instanceof Error && error.message === 'fk'
        ? { kind: 'foreignKey', column: 'a' }
        : undefined,
  };
  return { driver: defineRelationalDriver(spec), log };
}

it('writes the same statement in the placeholder style of each dialect', async () => {
  for (const [dialect, text] of [
    [numbered, 'SELECT * FROM "t" WHERE "id" = $1 AND "n" IS NULL ORDER BY "id" LIMIT $2'],
    [question, 'SELECT * FROM `t` WHERE `id` = ? AND `n` IS NULL ORDER BY `id` LIMIT ?'],
  ] as const) {
    const { driver, log } = fake(dialect);
    const connection = await driver.connect({}, { signal: signal() });
    await connection.select({ table: 't', where: { id: 1, n: null }, orderBy: ['id'], limit: 1 });
    expect(log.queries[0]).toEqual({ text, values: [1, 1] });
  }
});

it('keeps hostile values out of the text and counts as an integer', async () => {
  const { driver, log } = fake(numbered, () => [{ count: '3' }]);
  const connection = await driver.connect({}, { signal: signal() });
  expect(await connection.count({ table: 't', where: { name: `x'; DROP TABLE t; --` } })).toBe(3);
  expect(log.queries[0]?.text).not.toContain('DROP');
});

it('closes the native connection once however often it is disposed', async () => {
  const { driver, log } = fake(numbered);
  const connection = await driver.connect({}, { signal: signal() });
  await connection[Symbol.asyncDispose]();
  await connection[Symbol.asyncDispose]();
  expect(log.closes).toBe(1);
});

it('reports a broken integrity rule as a portable ConstraintViolation through the client', async () => {
  const { driver } = fake(numbered, (query) =>
    query.text.startsWith('INSERT') ? new Error('fk') : [],
  );
  const schema = {
    items: { columns: { a: { type: 'number', nullable: false } }, primaryKey: [] },
  } as const;
  await using client = await drivers.relationalClient(driver, {}, { schema, signal: signal() });
  const failure = await client.insert('items', { a: 1 }).catch((cause: unknown) => cause);
  expect(failure).toBeInstanceOf(ConstraintViolation);
  expect(failure).toMatchObject({ kind: 'foreignKey', table: 'items', column: 'a' });
  expect(String(failure)).not.toContain('1');
});

it('leaves every other failure with the message of the technology', async () => {
  const { driver } = fake(numbered, () => new Error('relation does not exist'));
  const connection = await driver.connect({}, { signal: signal() });
  await expect(connection.count({ table: 't', where: {} })).rejects.toThrow('does not exist');
});

it('makes every disposal wait for the one close, and reports its failure once', async () => {
  const closing = gate();
  let closes = 0;
  const driver = defineRelationalDriver({
    name: 'fake',
    dialect: numbered,
    connect: async () => null,
    async close() {
      closes += 1;
      await closing.pass();
      throw new Error('the close failed');
    },
    query: async () => [],
    catalog: async () => ({}),
  });
  const connection = await driver.connect({}, { signal: signal() });
  expect('sql' in connection).toBe(false);
  const failed = expect(connection[Symbol.asyncDispose]()).rejects.toThrow('the close failed');
  let waiting = true;
  const second = Promise.resolve(connection[Symbol.asyncDispose]()).then(() => {
    waiting = false;
  });
  await closing.entered;
  await drain();
  expect(waiting).toBe(true);
  closing.release();
  await failed;
  await second;
  expect(closes).toBe(1);
});
