import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateOpenApi } from '../../../../../src/artifacts';
import type { PortableHttpContract } from 'tinfra/codegen';
import { expect, it } from 'vitest';
import { importOpenApi } from '../../../../../src/sources/compiler/importers/openapi';

it('round trips REST methods and path and query parameters', async () => {
  const source = 'root0/api.json';
  const string = `${source}#/string`;
  const array = `${source}#/array`;
  const body = `${source}#/body`;
  const common = { source, pointer: '/operation', responses: [{ status: 204 }] };
  const contract: PortableHttpContract = {
    version: 1,
    protocol: 'http',
    sources: [{ id: source, sha256: 'a'.repeat(64) }],
    schemas: [
      { id: string, source, pointer: '/string', schema: { type: 'string' } },
      {
        id: array,
        source,
        pointer: '/array',
        schema: { type: 'array', items: { type: 'string' } },
      },
      {
        id: body,
        source,
        pointer: '/body',
        schema: { type: 'object', properties: { name: { type: 'string' } } },
      },
    ],
    operations: [
      {
        ...common,
        id: 'get',
        method: 'GET',
        path: '/items/{id}',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: string },
          {
            name: 'tag',
            in: 'query',
            required: false,
            schema: array,
            style: 'form',
            explode: true,
          },
        ],
      },
      {
        ...common,
        id: 'delete',
        method: 'DELETE',
        path: '/items/{id}',
        parameters: [{ name: 'id', in: 'path', required: true, schema: string }],
      },
      {
        ...common,
        id: 'put',
        method: 'PUT',
        path: '/items',
        parameters: [],
        requestBody: { required: true, schema: body },
      },
      {
        ...common,
        id: 'patch',
        method: 'PATCH',
        path: '/items',
        parameters: [],
        requestBody: { required: true, schema: body },
      },
    ],
  };
  const root = await mkdtemp(join(tmpdir(), 'tinfra-roundtrip-'));
  try {
    const documentPath = join(root, 'api.yaml');
    const document = generateOpenApi(contract, 'REST').files['openapi.yaml'];
    if (document === undefined) throw new Error('Missing OpenAPI document');
    await writeFile(documentPath, document);
    const imported = await importOpenApi(documentPath, { roots: [root] });
    expect(imported.operations.map(({ id, method, path }) => ({ id, method, path }))).toEqual(
      expect.arrayContaining([
        { id: 'get', method: 'GET', path: '/items/{id}' },
        { id: 'delete', method: 'DELETE', path: '/items/{id}' },
        { id: 'put', method: 'PUT', path: '/items' },
        { id: 'patch', method: 'PATCH', path: '/items' },
      ]),
    );
    expect(imported.operations.find(({ id }) => id === 'get')?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'id', in: 'path', required: true }),
        expect.objectContaining({ name: 'tag', in: 'query', style: 'form', explode: true }),
      ]),
    );
    for (const id of ['put', 'patch'])
      expect(imported.operations.find((item) => item.id === id)?.requestBody?.required).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
