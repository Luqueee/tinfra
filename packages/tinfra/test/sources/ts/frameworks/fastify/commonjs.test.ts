import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { fastifySourceImporter } from '../../../../../src/sources/ts';

async function discover(source: string) {
  const root = mkdtempSync(join(tmpdir(), 'tinfra-fastify-'));
  try {
    writeFileSync(join(root, 'app.cjs'), source);
    return await fastifySourceImporter.load({
      root,
      entry: 'app.cjs',
      operations: [{ id: 'hello', method: 'GET', path: '/' }],
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const route = `app.get('/', { schema: { response: { 200: { type: 'string' } } } }, () => {});`;

it.each([
  `const app = require('fastify')(); ${route}`,
  `const app = require('fastify')({ logger: true }); ${route}`,
  `const fastify = require('fastify'); const app = fastify(); ${route}`,
])('finds the instance created from CommonJS require (%#)', async (source) => {
  const { contract } = await discover(source);
  expect(contract.operations[0]?.path).toBe('/');
});

it('ignores instances created from other modules', async () => {
  await expect(discover(`const app = require('express')(); ${route}`)).rejects.toMatchObject({
    name: 'SourceError',
    kind: 'fastify',
  });
});
