import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { fastifySourceImporter } from '../../../../../src/sources/ts';

async function discover(source: string, path = '/x', extra?: string) {
  const root = mkdtempSync(join(tmpdir(), 'tinfra-fastify-'));
  try {
    writeFileSync(join(root, 'app.mjs'), `import fastify from 'fastify'; ${source}`);
    if (extra) writeFileSync(join(root, 'plugin.mjs'), extra);
    return await fastifySourceImporter.load({
      root,
      entry: 'app.mjs',
      operations: [{ id: 'resource', method: 'GET', path }],
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const schema = `schema: { response: { 200: { type: 'string' } } }`;
it('supports route options and local plugin prefixes', async () => {
  const result = await discover(
    `const app = fastify(); function plugin(instance) { instance.route({ method: 'GET', url: '/x', ${schema}, handler() {} }); } app.register(plugin, { prefix: '/api' });`,
    '/api/x',
  );
  expect(result.contract.operations[0]?.path).toBe('/api/x');
});
it('supports imported plugins', async () => {
  const result = await discover(
    `import { plugin } from './plugin.mjs'; const app = fastify(); app.register(plugin, { prefix: '/api' });`,
    '/api/x',
    `export function plugin(app) { app.get('/x', { ${schema} }, () => {}); }`,
  );
  expect(result.contract.operations[0]?.path).toBe('/api/x');
});
it('reads route options declared as a top-level const', async () => {
  const result = await discover(
    `const app = fastify(); const opts = { ${schema} }; app.get('/x', opts, () => {});`,
  );
  expect(result.contract.operations[0]?.path).toBe('/x');
});
it.each([
  `const app = fastify({ ajv: {} });`,
  `const app = fastify(); const opts = { preHandler: f, ${schema} }; app.get('/x', opts, () => {});`,
  `const app = fastify(); let opts = { ${schema} }; app.get('/x', opts, () => {});`,
  `const app = fastify(); app.get('/x', makeOptions(), () => {});`,
  `const app = fastify(); app.addHook('onRequest', () => {});`,
  `const app = fastify(); app.addSchema({});`,
  `const app = fastify(); app.register(cors);`,
  `const app = fastify(); helper(app);`,
  `const app = fastify(); if (flag) app.get('/x', { ${schema} }, () => {});`,
  `const app = fastify(); app.get('/x', { preHandler: f, ${schema} }, () => {});`,
  `const app = fastify(); app.route({ method: ['GET'], url: '/x', ${schema}, handler: f });`,
  `const app = fastify(); app.get(path, { ${schema} }, () => {});`,
  `const app = fastify(); app.get('/x', { schema: { response: { 400: { type: 'string' } } } }, () => {});`,
  `const app = fastify(); app.get('/x', { schema: { body: { type: 'string' }, response: { 200: { type: 'string' } } } }, () => {});`,
  `const app = fastify(); app.get('/x', { schema: { params: { type: 'object', properties: { extra: { type: 'string' } } }, response: { 200: { type: 'string' } } } }, () => {});`,
  `const app = fastify(); app.get('/x', { ${schema} }, () => {}); app.get('/x', { ${schema} }, () => {});`,
])('rejects unsupported routes', async (source) => {
  await expect(discover(source)).rejects.toMatchObject({ name: 'SourceError', kind: 'fastify' });
});

it('rejects regex paths', async () => {
  await expect(
    discover(
      `const app = fastify(); app.get('/x/:id(\\\\d+)', { ${schema} }, () => {});`,
      '/x/:id(\\d+)',
    ),
  ).rejects.toMatchObject({ name: 'SourceError', kind: 'fastify' });
});
