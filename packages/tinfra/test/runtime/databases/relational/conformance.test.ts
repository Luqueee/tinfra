import { expect, it } from 'vitest';
import { conformance } from '../../../../src/runtime';
import type { DatabaseSchema } from '../../../../src/protocols';
import { memoryDriver } from './memory-driver';

const schema = {
  items: {
    columns: { id: { type: 'number', nullable: false }, note: { type: 'string', nullable: true } },
    primaryKey: ['id'],
  },
} as const satisfies DatabaseSchema;
const rows = [
  { id: 1, note: null },
  { id: 2, note: 'x' },
];

for (const check of conformance.relational(memoryDriver(schema, { items: rows }).driver, {
  outputs: {},
  table: 'items',
  schema: schema.items,
  rows,
}))
  it(`the in-memory driver ${check.name}`, () => check.run());

it('fails a driver that returns the wrong rows', async () => {
  const wrong = memoryDriver(schema, {
    items: [rows[1] ?? {}, rows[0] ?? {}, { id: 3, note: null }],
  });
  const [catalog, select] = conformance.relational(wrong.driver, {
    outputs: {},
    table: 'items',
    schema: schema.items,
    rows,
  });
  await catalog?.run();
  await expect(select?.run()).rejects.toThrow();
});
