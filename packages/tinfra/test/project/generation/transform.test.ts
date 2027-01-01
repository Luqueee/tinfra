import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { checkProjects, generateProjects } from '../../../src/project/generation/generate';
import { prepareBinding } from '../../../src/project/generation/prepare';
import type { PortableHttpContract } from '../../../src/protocols/contracts/http';
import { defineSourceAdapter } from '../../../src/sources';

const entry = resolve('packages/tinfra/src/index.ts');
const resources = resolve('packages/tinfra/src/infrastructure/index.ts');
const rename = `(contract) => ({ ...contract, operations: contract.operations.map((operation) => ({ ...operation, id: 'renamed' })) })`;
let cwd = '';

const contractFile = () => join(cwd, '.tinfra/contracts/api.mjs');

async function configure(transform: string) {
  await writeFile(
    join(cwd, 'tinfra.config.ts'),
    `import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)};
export default tinfra.bind('api', external({ url: 'http://api' }), {
  source: { kind: 'openapi', files: ['api.json'], roots: ['.'] },
  openapi: 'docs/api.yaml',
  transform: ${transform},
});\n`,
  );
}

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'tinfra-transform-'));
  const ok = { 200: { description: 'ok' } };
  await writeFile(
    join(cwd, 'api.json'),
    JSON.stringify({
      openapi: '3.1.0',
      paths: { '/items': { get: { operationId: 'list', responses: ok } } },
    }),
  );
});
afterEach(() => rm(cwd, { recursive: true, force: true }));

it('emits the transformed contract, and checks it the same way', async () => {
  await configure(rename);
  await generateProjects({ cwd });
  expect(await readFile(contractFile(), 'utf8')).toContain('renamed');
  expect(await readFile(join(cwd, 'docs/api.yaml'), 'utf8')).toContain('renamed');
  expect((await checkProjects({ cwd })).flatMap(({ stale }) => stale)).toEqual([]);
  await configure(`(contract) => contract`);
  expect((await checkProjects({ cwd })).flatMap(({ stale }) => stale)).toContain(
    '.tinfra/contracts/api.mjs',
  );
});

it.each([
  [
    'duplicate operation IDs',
    `(contract) => ({ ...contract, operations: [...contract.operations, ...contract.operations] })`,
    'list',
  ],
  [
    'an unknown schema',
    `(contract) => ({ ...contract, operations: contract.operations.map((operation) => ({ ...operation, responses: [{ status: 200, schema: 'nowhere' }] })) })`,
    'Unknown response schema',
  ],
  ['other sources', `(contract) => ({ ...contract, sources: [] })`, 'keep the imported `sources`'],
])('writes nothing when a transformation yields %s', async (_name, transform, reason) => {
  await configure(transform);
  await expect(generateProjects({ cwd })).rejects.toThrow(reason);
  await expect(checkProjects({ cwd })).rejects.toThrow(reason);
  expect(existsSync(join(cwd, '.tinfra/contracts'))).toBe(false);
  expect(existsSync(join(cwd, 'docs'))).toBe(false);
});

it('keeps what the source discovered in its cache, not what a transformation changed', async () => {
  let discoveries = 0;
  const imported: PortableHttpContract = {
    version: 1,
    protocol: 'http',
    sources: [{ id: 'root0/api', sha256: '0'.repeat(64) }],
    schemas: [],
    operations: [
      {
        id: 'list',
        method: 'GET',
        path: '/items',
        parameters: [],
        responses: [{ status: 200 }],
        source: 'root0/api',
        pointer: '/list',
      },
    ],
  };
  const adapter = defineSourceAdapter({
    kind: 'fixed',
    version: '1',
    decode: (source) => source,
    discover: async () => {
      discoveries += 1;
      return { contract: imported, diagnostics: [] };
    },
    fingerprint: async () => 'same',
  });
  const options = {
    cwd,
    name: 'api',
    source: { kind: 'fixed' },
    registry: new Map([['fixed', adapter]]),
    signal: new AbortController().signal,
    write: true,
  };
  await prepareBinding({ ...options, write: false });
  expect(existsSync(join(cwd, '.tinfra'))).toBe(false);
  discoveries = 0;
  await prepareBinding({
    ...options,
    transform: (contract) => {
      for (const operation of contract.operations) Object.assign(operation, { id: 'inPlace' });
      return contract;
    },
  });
  await prepareBinding(options);
  expect(discoveries).toBe(1);
  const module = await readFile(contractFile(), 'utf8');
  expect(module).toContain('list');
  expect(module).not.toContain('inPlace');
});
