import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { importOpenApi } from '../../../../../src/sources/compiler/importers/openapi';

it('imports shared external references and a recursive schema graph', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-openapi-'));
  try {
    await writeFile(
      join(root, 'shared.json'),
      JSON.stringify({
        Id: { type: 'string' },
        Node: { type: 'object', properties: { next: { $ref: '#/Node' } } },
      }),
    );
    await writeFile(
      join(root, 'api.json'),
      JSON.stringify({
        openapi: '3.1.0',
        paths: {
          '/{first}/{second}': {
            get: {
              operationId: 'getNode',
              parameters: ['first', 'second'].map((name) => ({
                name,
                in: 'path',
                required: true,
                schema: { $ref: 'shared.json#/Id' },
              })),
              responses: {
                200: {
                  description: 'ok',
                  content: { 'application/json': { schema: { $ref: 'shared.json#/Node' } } },
                },
              },
            },
          },
        },
      }),
    );
    const contract = await importOpenApi(join(root, 'api.json'), { roots: [root] });
    const sharedId = 'root0/shared.json#/Id';
    expect(contract.sources.map((source) => source.id)).toEqual([
      'root0/api.json',
      'root0/shared.json',
    ]);
    const parameters = contract.operations[0]?.parameters ?? [];
    expect(parameters).toHaveLength(2);
    for (const parameter of parameters) {
      expect(contract.schemas.find((schema) => schema.id === parameter.schema)?.schema).toEqual({
        $ref: sharedId,
      });
    }
    expect(contract.schemas.filter((schema) => schema.id === sharedId)).toHaveLength(1);
    expect(
      contract.schemas.find((schema) => schema.id === 'root0/shared.json#/Node')?.schema,
    ).toEqual({
      type: 'object',
      properties: { next: { $ref: 'root0/shared.json#/Node' } },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function importResponse(content: Record<string, unknown>) {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-openapi-'));
  try {
    const responses = {
      201: { description: 'created' },
      409: { description: 'conflict', content },
    };
    await writeFile(
      join(root, 'api.json'),
      JSON.stringify({
        openapi: '3.1.0',
        paths: { '/items': { post: { operationId: 'create', responses } } },
      }),
    );
    return await importOpenApi(join(root, 'api.json'), { roots: [root] });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

it('imports a Problem Details response as JSON', async () => {
  const schema = { type: 'object', properties: { title: { type: 'string' } } };
  const contract = await importResponse({ 'application/problem+json': { schema } });
  const response = contract.operations[0]?.responses?.[1];
  expect(response?.status).toBe(409);
  expect(contract.schemas.find((item) => item.id === response?.schema)?.schema).toEqual(schema);
});

it.each([
  [['text/plain'], 'unsupported field text/plain'],
  [['application/xml'], 'unsupported field application/xml'],
  [['application/json', 'application/problem+json'], 'only one JSON media type'],
])('rejects the response media types %j', async (types, message) => {
  const content = Object.fromEntries(types.map((type) => [type, { schema: { type: 'string' } }]));
  await expect(importResponse(content)).rejects.toThrow(message);
});

it('rejects references through symlinks outside permitted roots', async () => {
  const base = await mkdtemp(join(tmpdir(), 'tinfra-openapi-'));
  const root = join(base, 'root');
  try {
    await mkdir(root);
    await writeFile(join(base, 'outside.json'), JSON.stringify({ type: 'string' }));
    await symlink(join(base, 'outside.json'), join(root, 'linked.json'));
    await writeFile(
      join(root, 'api.json'),
      JSON.stringify({
        openapi: '3.1.0',
        paths: {
          '/{id}': {
            get: {
              operationId: 'getItem',
              parameters: [
                { name: 'id', in: 'path', required: true, schema: { $ref: 'linked.json' } },
              ],
              responses: { 200: { description: 'ok' } },
            },
          },
        },
      }),
    );
    await expect(importOpenApi(join(root, 'api.json'), { roots: [root] })).rejects.toThrow(
      'outside permitted roots',
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

it.each([
  [{ name: 'q', in: 'query', style: 'spaceDelimited', schema: { type: 'string' } }, 'form/explode'],
  [
    {
      name: 'q',
      in: 'query',
      explode: false,
      schema: { type: 'array', items: { type: 'string' } },
    },
    'form/explode',
  ],
  [{ name: 'q', in: 'query', explode: 'false', schema: { type: 'string' } }, 'form/explode'],
  [{ name: 'q', in: 'query', schema: { type: 'object' } }, 'parameter must use'],
  [{ name: 'cookie', in: 'cookie', schema: { type: 'string' } }, 'unsupported parameter'],
])('rejects unsupported parameter serialization %#', async (parameter, message) => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-openapi-'));
  try {
    await writeFile(
      join(root, 'api.json'),
      JSON.stringify({
        openapi: '3.1.0',
        paths: {
          '/items': {
            get: {
              operationId: 'items',
              parameters: [parameter],
              responses: { 200: { description: 'ok' } },
            },
          },
        },
      }),
    );
    await expect(importOpenApi(join(root, 'api.json'), { roots: [root] })).rejects.toThrow(message);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function importQueryParameter(schema: unknown, explode: boolean) {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-openapi-'));
  try {
    await writeFile(
      join(root, 'shared.json'),
      JSON.stringify({
        Kind: { type: 'string', enum: ['kena', 'custom'] },
        Ids: { type: 'array', items: { type: 'string' } },
      }),
    );
    await writeFile(
      join(root, 'api.json'),
      JSON.stringify({
        openapi: '3.1.0',
        paths: {
          '/items': {
            get: {
              operationId: 'items',
              parameters: [{ name: 'q', in: 'query', explode, schema }],
              responses: { 200: { description: 'ok' } },
            },
          },
        },
      }),
    );
    const contract = await importOpenApi(join(root, 'api.json'), { roots: [root] });
    return contract.operations[0]?.parameters?.[0];
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

it.each([{ type: 'string' }, { $ref: 'shared.json#/Kind' }])(
  'drops explode false from a scalar query parameter %j',
  async (schema) => {
    const parameter = await importQueryParameter(schema, false);
    expect(parameter).toMatchObject({ name: 'q', in: 'query' });
    expect(parameter).not.toHaveProperty('explode');
  },
);

it.each([{ type: 'array', items: { type: 'string' } }, { $ref: 'shared.json#/Ids' }])(
  'rejects explode false on an array query parameter %j',
  async (schema) => {
    await expect(importQueryParameter(schema, false)).rejects.toThrow(
      'explode false is supported only for scalars',
    );
  },
);

it('keeps explode true on a query parameter', async () => {
  const parameter = await importQueryParameter({ $ref: 'shared.json#/Ids' }, true);
  expect(parameter).toHaveProperty('explode', true);
});

it.each([
  { security: [{ apiKey: [] }] },
  { requestBody: { content: { 'text/plain': { schema: { type: 'string' } } } } },
])('rejects unsupported operation features %#', async (extra) => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-openapi-'));
  try {
    await writeFile(
      join(root, 'api.json'),
      JSON.stringify({
        openapi: '3.1.0',
        paths: {
          '/items': {
            post: {
              operationId: 'items',
              ...extra,
              responses: { 200: { description: 'ok' } },
            },
          },
        },
      }),
    );
    await expect(importOpenApi(join(root, 'api.json'), { roots: [root] })).rejects.toThrow(
      'unsupported field',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.each([
  {},
  { summary: 'Items' },
  { description: 'Item collection' },
  { summary: 'Items', description: 'Item collection' },
])('rejects path items without operations %#', async (pathItem) => {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-openapi-'));
  try {
    await writeFile(
      join(root, 'api.json'),
      JSON.stringify({
        openapi: '3.1.0',
        paths: {
          '/available': {
            get: { operationId: 'available', responses: { 200: { description: 'ok' } } },
          },
          '/items': pathItem,
        },
      }),
    );
    await expect(importOpenApi(join(root, 'api.json'), { roots: [root] })).rejects.toThrow(
      '/items: path item must contain a supported operation',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function withDocument(document: unknown, run: (path: string, root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-openapi-'));
  try {
    await writeFile(join(root, 'api.json'), JSON.stringify(document));
    await run(join(root, 'api.json'), root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const described = {
  openapi: '3.1.0',
  security: [{ bearerAuth: [] }],
  'x-owner': 'team',
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } },
    headers: { Source: { schema: { type: 'string' } } },
  },
  paths: {
    '/things': {
      get: {
        operationId: 'listThings',
        security: [{ bearerAuth: [] }],
        'x-internal': true,
        responses: {
          200: {
            description: 'ok',
            headers: { 'x-source': { $ref: '#/components/headers/Source' } },
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  'x-go-type': 'Thing',
                  properties: { 'x-request-id': { type: 'string', format: 'uuid' } },
                },
              },
            },
          },
        },
      },
    },
  },
};

it('rejects security, headers and extensions unless the caller ignores them', async () => {
  await withDocument(described, async (path, root) => {
    await expect(importOpenApi(path, { roots: [root] })).rejects.toThrow(/unsupported field/);
    await expect(importOpenApi(path, { roots: [root], ignore: ['security'] })).rejects.toThrow(
      /unsupported field/,
    );
    await expect(
      importOpenApi(path, { roots: [root], ignore: ['security', 'headers'] }),
    ).rejects.toThrow(/unsupported (field|schema keyword) x-/);
  });
});

it('drops only what is ignored and keeps property names that look like extensions', async () => {
  await withDocument(described, async (path, root) => {
    const contract = await importOpenApi(path, {
      roots: [root],
      ignore: ['security', 'headers', 'extensions'],
    });
    const schema = contract.schemas.find((item) => item.pointer.endsWith('/schema'))?.schema;
    expect(schema).toEqual({
      type: 'object',
      properties: { 'x-request-id': { type: 'string', format: 'uuid' } },
    });
    expect(contract.operations.map((item) => item.id)).toEqual(['listThings']);
  });
});

it('keeps keywords next to a $ref as an allOf of the reference and the siblings', async () => {
  await withDocument(
    {
      openapi: '3.1.0',
      components: { schemas: { Id: { type: 'string', minLength: 1 } } },
      paths: {
        '/things': {
          get: {
            operationId: 'listThings',
            responses: {
              200: {
                description: 'ok',
                content: {
                  'application/json': {
                    schema: {
                      $ref: '#/components/schemas/Id',
                      description: 'the id',
                      default: 'a',
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    async (path, root) => {
      const contract = await importOpenApi(path, { roots: [root] });
      const response = contract.schemas.find((item) => item.pointer.endsWith('/schema'));
      expect(response?.schema).toEqual({
        allOf: [
          { $ref: 'root0/api.json#/components/schemas/Id' },
          { description: 'the id', default: 'a' },
        ],
      });
    },
  );
});

const content = { 'application/json': { schema: { type: 'string' } } };
const paths = Object.fromEntries(
  Array.from({ length: 21 }, (_, i) => {
    const get = { operationId: `op${i}`, responses: { 200: { description: 'ok', content } } };
    return [`/p${i}`, { get }];
  }),
);

it.each([
  [{}, 20, 128, '{ operations: 21 }'],
  [{ operations: 30, schemas: 2 }, 30, 2, '{ schemas: 21 }'],
  [{ schemas: 2 }, 20, 2, '{ operations: 21, schemas: 21 }'],
])('says how to raise the slice limits %o', async (limits, operations, schemas, raise) => {
  await withDocument({ openapi: '3.1.0', paths }, async (path, root) => {
    await expect(importOpenApi(path, { roots: [root], limits })).rejects.toThrow(
      `21 operations and 21 schemas, maximum ${operations} operations and ${schemas} schemas. Raise it with \`limits: ${raise}\``,
    );
    const raised = { operations: 21, schemas: 21 };
    const contract = await importOpenApi(path, { roots: [root], limits: raised });
    expect(contract.operations).toHaveLength(21);
  });
});
