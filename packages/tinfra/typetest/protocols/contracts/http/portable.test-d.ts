import { expectTypeOf } from 'vitest';
import type { JsonValue } from 'tinfra/protocols';
import type { PortableHttpContract } from 'tinfra/codegen';

const contract: PortableHttpContract = {
  version: 1,
  protocol: 'http',
  sources: [{ id: 'api.yaml', sha256: 'digest' }],
  schemas: [
    { id: 'api.yaml#/User', source: 'api.yaml', pointer: '/User', schema: { type: 'object' } },
  ],
  operations: [
    {
      id: 'getUser',
      method: 'GET',
      path: '/users/{id}',
      parameters: [{ name: 'id', in: 'path', required: true, schema: 'api.yaml#/User' }],
      responses: [{ status: 200, schema: 'api.yaml#/User' }, { status: 204 }],
      source: 'api.yaml',
      pointer: '/paths/~1users~1{id}/get',
    },
  ],
};

// @ts-expect-error portable JSON cannot contain functions
const invalid: JsonValue = () => 'not JSON';
// @ts-expect-error unsupported IR versions cannot be mistaken for version 1
const invalidVersion: PortableHttpContract = { ...contract, version: 2 };
expectTypeOf(invalid).toEqualTypeOf<JsonValue>();
expectTypeOf(invalidVersion).toEqualTypeOf<PortableHttpContract>();
