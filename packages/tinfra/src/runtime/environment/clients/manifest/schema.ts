import { Schema } from 'effect';
import type { ManifestService } from './model';

const body = Schema.Struct({ required: Schema.Boolean, schema: Schema.String });
const param = Schema.Struct({ name: Schema.String, schema: Schema.String });
const header = Schema.Struct({
  name: Schema.String,
  required: Schema.Boolean,
  schema: Schema.String,
});
const response = Schema.Struct({
  status: Schema.Number,
  schema: Schema.optionalKey(Schema.String),
});
const operation = Schema.Struct({
  id: Schema.String,
  method: Schema.Literals(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  path: Schema.String,
  params: Schema.optionalKey(Schema.Array(param)),
  query: Schema.optionalKey(Schema.Array(header)),
  headers: Schema.optionalKey(Schema.Array(header)),
  body: Schema.optionalKey(body),
  responses: Schema.Array(response),
});
export const service = Schema.Struct({
  definitions: Schema.Record(Schema.String, Schema.Json),
  operations: Schema.Array(operation),
});

const generatedBrand = Symbol('tinfra.generated');

/** A validated service manifest carrying the generated client type. */
export interface Generated<Client> {
  readonly [generatedBrand]: true;
  readonly service: ManifestService;
  readonly client?: Client;
}

/**
 * Validates a generated service manifest for `Tinfra.bind`.
 * @typeParam Client - The generated client interface.
 * @param value - The service manifest.
 * @returns A branded generated contract.
 * @throws If the manifest has an invalid shape.
 * @example
 * ```ts
 * const contract = generated<MyClient>({ definitions: {}, operations: [] });
 * ```
 */
export function generated<Client>(value: ManifestService): Generated<Client> {
  return {
    [generatedBrand]: true,
    service: Schema.decodeUnknownSync(service, { onExcessProperty: 'error' })(value),
  };
}

export function isGenerated(value: unknown): value is Generated<unknown> {
  return typeof value === 'object' && value !== null && generatedBrand in value;
}
