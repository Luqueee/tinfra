import { expect, it } from 'vitest';
import type { JsonValue } from 'tinfra/protocols';
import type { PortableSchema } from 'tinfra/codegen';
import { bundleSchemas } from '../../../../../src/artifacts/schemas/json-schema';

function schemas(schema: JsonValue): readonly PortableSchema[] {
  return [{ id: 'api#/Node', source: 'api', pointer: '/Node', schema }];
}

it('bundles a supported schema', () => {
  const bundle = bundleSchemas(schemas({ type: 'string' }));
  expect(bundle.names.get('api#/Node')).toBe('schema0');
  expect(bundle.schema.$defs.schema0).toEqual({ type: 'string' });
});

it('rejects non-string and unknown references', () => {
  expect(() => bundleSchemas(schemas({ $ref: 42 }))).toThrow('Schema reference must be a string');
  expect(() => bundleSchemas(schemas({ $ref: 'missing' }))).toThrow(
    'Unknown schema reference: missing',
  );
});
