import { expect, it } from 'vitest';
import { ConstraintViolation } from '../../../../src/protocols';
import { defineRelationalDriver } from '../../../../src/runtime';
import type { InsertStatement, RelationalDriverSpec } from '../../../../src/runtime';

const signal = () => new AbortController().signal;

function technology(insert: RelationalDriverSpec<null>['insert']) {
  const queries: string[] = [];
  const spec: RelationalDriverSpec<null> = {
    name: 'fake',
    dialect: { quote: (n) => n, placeholder: () => '?' },
    connect: async () => null,
    close: async () => {},
    query: async (_c, { text }) => {
      queries.push(text);
      return [{ id: 1 }];
    },
    catalog: async () => ({}),
    constraint: (error) => (error instanceof Error ? { kind: 'unique' } : undefined),
    ...(insert ? { insert } : {}),
  };
  return { driver: defineRelationalDriver(spec), queries };
}

it('uses the insert of a technology that cannot return the row, instead of RETURNING', async () => {
  const seen: InsertStatement[] = [];
  const { driver, queries } = technology(async (_c, statement) => {
    seen.push(statement);
    return { id: 7 };
  });
  const connection = await driver.connect({}, { signal: signal() });
  expect(await connection.insert({ table: 't', values: { a: 1 } })).toEqual({ id: 7 });
  expect(seen).toEqual([{ table: 't', values: { a: 1 } }]);
  expect(queries).toEqual([]);
});

it('maps a broken integrity rule of a custom insert like any other statement', async () => {
  const { driver } = technology(async () => {
    throw new Error('duplicate');
  });
  const connection = await driver.connect({}, { signal: signal() });
  const failure = await connection.insert({ table: 't', values: {} }).catch((c: unknown) => c);
  expect(failure).toBeInstanceOf(ConstraintViolation);
  expect(failure).toMatchObject({ kind: 'unique', table: 't' });
});

it('keeps INSERT ... RETURNING for a technology without a custom insert', async () => {
  const { driver, queries } = technology(undefined);
  const connection = await driver.connect({}, { signal: signal() });
  await connection.insert({ table: 't', values: { a: 1 } });
  expect(queries[0]).toBe('INSERT INTO t (a) VALUES (?) RETURNING *');
});
