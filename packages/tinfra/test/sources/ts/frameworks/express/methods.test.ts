import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { expressSourceAdapter, expressSourceImporter } from '../../../../../src/sources/ts';

const context = { cwd: process.cwd(), signal: new AbortController().signal };
async function discover(
  source: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
) {
  const root = mkdtempSync(join(tmpdir(), 'tinfra-express-methods-'));
  try {
    writeFileSync(
      join(root, 'app.mjs'),
      `import express from 'express';\nconst app = express();\n${source}`,
    );
    return await expressSourceImporter.load({
      root,
      entry: 'app.mjs',
      operation: { id: 'resource', method, path },
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

it.each(['GET', 'DELETE'] as const)('discovers %s path parameters', async (method) => {
  const { contract } = await discover(
    `app.${method.toLowerCase()}('/users/:id', (req, res) => res.json({ ok: true }));`,
    method,
    '/users/:id',
  );
  const operation = contract.operations[0];
  expect(operation).toMatchObject({
    method,
    path: '/users/{id}',
    parameters: [{ name: 'id', in: 'path', required: true }],
  });
  expect(
    contract.schemas.find((schema) => schema.id === operation?.parameters[0]?.schema)?.schema,
  ).toEqual({ type: 'string' });
});

it.each(['PUT', 'PATCH'] as const)('discovers %s bodies and path parameters', async (method) => {
  const { contract } = await discover(
    `app.use(express.json()); app.${method.toLowerCase()}('/users/:id', (req, res) => { const name = req.body.name; if (typeof name !== 'string') return res.status(400).json({ error: 'bad' }); return res.json({ name }); });`,
    method,
    '/users/:id',
  );
  expect(contract.operations[0]).toMatchObject({
    method,
    path: '/users/{id}',
    requestBody: { required: true },
    parameters: [{ name: 'id', in: 'path' }],
  });
});

it('discovers required and optional proven string query fields', async () => {
  const { contract } = await discover(
    `app.get('/users', (req, res) => { const name = req.query.name; const { filter } = req.query; if (typeof name !== 'string') return res.status(400).json({ error: 'name' }); if (filter !== undefined && typeof filter !== 'string') return res.status(422).json({ error: 'filter' }); return res.json({ name }); });`,
    'GET',
    '/users',
  );
  expect(contract.operations[0]?.parameters).toMatchObject([
    { name: 'name', in: 'query', required: true },
    { name: 'filter', in: 'query', required: false },
  ]);
});

it('discovers proven string arrays', async () => {
  const { contract } = await discover(
    `app.get('/users', (req, res) => { const tags = req.query.tags; if (!Array.isArray(tags) || !tags.every(tag => typeof tag === 'string')) return res.status(400).json({ error: 'tags' }); return res.json({ ok: true }); });`,
    'GET',
    '/users',
  );
  const parameter = contract.operations[0]?.parameters[0];
  expect(parameter).toMatchObject({
    name: 'tags',
    in: 'query',
    required: true,
    style: 'form',
    explode: true,
  });
  expect(contract.schemas.find((schema) => schema.id === parameter?.schema)?.schema).toEqual({
    type: 'array',
    items: { type: 'string' },
  });
});

it('composes parameterized router mounts', async () => {
  const { contract } = await discover(
    `const router = express.Router(); router.get('/users/:id', (req, res) => res.json({ ok: true })); app.use('/orgs/:org', router);`,
    'GET',
    '/orgs/:org/users/:id',
  );
  expect(contract.operations[0]).toMatchObject({
    path: '/orgs/{org}/users/{id}',
    parameters: [
      { name: 'org', in: 'path' },
      { name: 'id', in: 'path' },
    ],
  });
});

it.each([
  [`app.get('/users/:id(\\d+)', (req, res) => res.json({ ok: true }));`, '/users/:id(\\d+)'],
  [`app.get('/users/:id/:id', (req, res) => res.json({ ok: true }));`, '/users/:id/:id'],
  [
    `app.get('/users', (req, res) => { const query = req.query; return res.json({ ok: true }); });`,
    '/users',
  ],
  [
    `app.get('/users', (req, res) => { const tags = req.query.tags; return res.json({ ok: true }); });`,
    '/users',
  ],
  [
    `app.get('/users', (req, res) => { const tags = req.query.tags; if (!Array.isArray(tags) || !tags.every(async tag => typeof tag === 'string')) return res.status(400).json({ error: 'bad' }); return res.json({ ok: true }); });`,
    '/users',
  ],
  [
    `app.get('/users', (req, res) => { const name = req.body.name; if (typeof name !== 'string') return res.status(400).json({ error: 'bad' }); return res.json({ name }); });`,
    '/users',
  ],
  [
    `app.get('/users', (req, res) => res.json({ ok: true })); app.get('/users', (req, res) => res.json({ ok: true }));`,
    '/users',
  ],
])('rejects unproven or ambiguous routes', async (source, path) => {
  await expect(discover(source, 'GET', path)).rejects.toMatchObject({
    name: 'SourceError',
    kind: 'express',
  });
});

it('includes the method in the adapter fingerprint', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tinfra-express-methods-'));
  try {
    writeFileSync(join(root, 'app.mjs'), 'const app = 1;');
    const source = {
      kind: 'express',
      root,
      entry: 'app.mjs',
      operation: { id: 'resource', path: '/users' },
    };
    const first = await expressSourceAdapter.fingerprint(source, context);
    expect(first).toBeDefined();
    expect(
      await expressSourceAdapter.fingerprint(
        { ...source, operation: { ...source.operation, method: 'GET' } },
        context,
      ),
    ).not.toBe(first);
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
      expect(
        await expressSourceAdapter.fingerprint(
          { ...source, operation: { ...source.operation, method } },
          context,
        ),
      ).toBeDefined();
    expect(() =>
      expressSourceAdapter.fingerprint(
        { ...source, operation: { ...source.operation, method: 'OPTIONS' } },
        context,
      ),
    ).toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
