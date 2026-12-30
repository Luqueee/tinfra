import { expect, it } from 'vitest';
import { parse } from 'yaml';
import type { PortableHttpContract } from 'tinfra/codegen';
import { generateOpenApi } from '../../../../../src/artifacts/generation/http/openapi';

const contract: PortableHttpContract = {
  version: 1,
  protocol: 'http',
  sources: [{ id: 'api', sha256: 'a'.repeat(64) }],
  schemas: [
    {
      id: 'string',
      source: 'api',
      pointer: '/string',
      schema: { type: 'string', enum: ['a', 'b'] },
    },
    {
      id: 'body',
      source: 'api',
      pointer: '/body',
      schema: { type: 'object', properties: { value: { $ref: 'string' } }, required: ['value'] },
    },
  ],
  operations: [
    {
      id: 'update',
      method: 'POST',
      path: '/items/{id}',
      source: 'api',
      pointer: '/update',
      parameters: [{ name: 'id', in: 'path', required: true, schema: 'string' }],
      requestBody: { required: true, schema: 'body' },
      responses: [{ status: 204 }, { status: 200, schema: 'body' }],
    },
  ],
};

it('maps schemas, parameters, body and responses into deterministic OpenAPI YAML', () => {
  const first = generateOpenApi(contract, 'Example').files['openapi.yaml'] ?? '';
  expect(first).not.toBe('');
  expect(generateOpenApi(contract, 'Example').files['openapi.yaml']).toBe(first);
  expect(parse(first)).toMatchObject({
    openapi: '3.1.0',
    info: { title: 'Example', version: '1.0.0' },
    components: {
      schemas: {
        schema0: {
          type: 'object',
          properties: { value: { $ref: '#/components/schemas/schema1' } },
        },
        schema1: { type: 'string', enum: ['a', 'b'] },
      },
    },
    paths: {
      '/items/{id}': {
        post: {
          operationId: 'update',
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              schema: { $ref: '#/components/schemas/schema1' },
            },
          ],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/schema0' } } },
          },
          responses: {
            '200': {
              content: { 'application/json': { schema: { $ref: '#/components/schemas/schema0' } } },
            },
            '204': { description: 'HTTP 204' },
          },
        },
      },
    },
  });
});

it('rejects references to absent schemas', () => {
  expect(() => generateOpenApi({ ...contract, schemas: [] }, 'Example')).toThrow(
    'Unknown schema reference',
  );
});
