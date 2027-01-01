import { expect, it } from 'vitest';
import { drivers } from '../../../../src/runtime';
import type { DatabaseSchema } from '../../../../src/protocols';
import { memoryDriver } from './memory-driver';

const schema = {
  users: { columns: { id: { type: 'number', nullable: false } }, primaryKey: ['id'] },
} as const satisfies DatabaseSchema;
const rows = { users: [{ id: 1 }] };

it('introspects through the driver, closes the connection and honors cancellation', async () => {
  const { driver, log } = memoryDriver(schema, rows);
  const source = drivers.relationalSchemaSource(driver);
  expect(await source.introspect({}, { signal: new AbortController().signal })).toEqual(schema);
  expect(log).toMatchObject({ connects: 1, closes: 1 });
  await expect(source.introspect({}, { signal: AbortSignal.abort() })).rejects.toThrow();
  expect(log).toMatchObject({ connects: 1, closes: 1 });
});
