import { Effect, Schema, SchemaGetter } from 'effect';
import { expect, it } from 'vitest';
import { http } from 'tinfra/protocols';

const asyncNumber = Schema.String.pipe(
  Schema.decodeTo(Schema.Number, {
    decode: SchemaGetter.transformEffect((value) => Effect.promise(async () => Number(value))),
    encode: SchemaGetter.transform((value) => String(value)),
  }),
);
const response = Schema.toStandardSchemaV1(asyncNumber);
const contract = http.define({
  count: { method: 'GET', path: '/count', responses: { 200: response } },
});

it('awaits a real asynchronous Effect Standard Schema transformation', async () => {
  const client = http.client({
    baseUrl: 'http://example.test',
    contract,
    fetch: async () => Response.json('42'),
  });
  await expect(client.count.call()).resolves.toBe(42);
});

it('rejects invalid values using the real Standard Schema implementation', async () => {
  const client = http.client({
    baseUrl: 'http://example.test',
    contract,
    fetch: async () => Response.json({ count: 42 }),
  });
  await expect(client.count.call()).rejects.toMatchObject({
    name: 'HttpValidationError',
    phase: 'response',
  });
});
