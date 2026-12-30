import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { prepareBinding } from '../../../src/project/generation/prepare';
import { openApiSourceAdapter } from '../../../src/project/generation/adapters';
import { checkProjects, generateProjects } from '../../../src/project/generation/generate';

const resources = resolve('packages/tinfra/src/infrastructure/index.ts');

const operation = (id: string) => ({
  operationId: id,
  security: [{ bearer: [] }],
  parameters: [{ name: 'id', in: 'path', required: true, schema: { $ref: '../common.yaml#/Id' } }],
  responses: {
    200: {
      description: 'ok',
      headers: { 'x-source': { schema: { type: 'string' } } },
      content: { 'application/json': { schema: { $ref: '../common.yaml#/Thing' } } },
    },
  },
});
const document = (id: string) => ({
  openapi: '3.1.0',
  'x-owner': 'team',
  security: [{ bearer: [] }],
  paths: { [`/${id}/{id}`]: { get: operation(id) } },
});

async function project() {
  const cwd = await mkdtemp(join(tmpdir(), 'tinfra-openapi-source-'));
  await mkdir(join(cwd, 'api/things'), { recursive: true });
  await mkdir(join(cwd, 'api/users'), { recursive: true });
  await writeFile(
    join(cwd, 'api/common.yaml'),
    'Id:\n  type: string\n  format: uuid\nThing:\n  type: object\n  description: A thing\n  properties:\n    id:\n      $ref: "#/Id"\n  required: [id]\n',
  );
  await writeFile(join(cwd, 'api/things/openapi.json'), JSON.stringify(document('things')));
  await writeFile(join(cwd, 'api/users/openapi.json'), JSON.stringify(document('users')));
  const source = {
    kind: 'openapi',
    files: ['api/things/openapi.json', 'api/users/openapi.json'],
    roots: ['api'],
    ignore: ['security', 'headers', 'extensions'],
  };
  const options = {
    cwd,
    name: 'api',
    source,
    registry: new Map([['openapi', openApiSourceAdapter]]),
    signal: new AbortController().signal,
  };
  return { cwd, options };
}

it('generates one contract from several documents, and reports it stale when a document changes', async () => {
  const { cwd, options } = await project();
  try {
    expect(await prepareBinding({ ...options, write: false })).toEqual(['.tinfra/api/contract.ts']);
    await prepareBinding({ ...options, write: true });
    const file = join(cwd, '.tinfra/api/contract.ts');
    const generated = await readFile(file, 'utf8');
    expect(generated).toContain('"things"');
    expect(generated).toContain('"users"');
    expect(generated.match(/export interface Schemas /g)).toHaveLength(1);
    expect(await prepareBinding({ ...options, write: false })).toEqual([]);

    await writeFile(
      join(cwd, 'api/common.yaml'),
      'Id:\n  type: string\nThing:\n  type: object\n  properties:\n    id:\n      $ref: "#/Id"\n    name:\n      type: string\n  required: [id]\n',
    );
    expect(await prepareBinding({ ...options, write: false })).toEqual(['.tinfra/api/contract.ts']);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

it('rejects what the documents carry unless the source ignores it, and names the file', async () => {
  const { cwd, options } = await project();
  try {
    const strict = { ...options, source: { ...options.source, ignore: [] } };
    await expect(prepareBinding({ ...strict, write: false })).rejects.toThrow(
      'api/things/openapi.json: root0/things/openapi.json: unsupported field',
    );
    const none = { ...options, source: { kind: 'openapi', files: [] } };
    await expect(prepareBinding({ ...none, write: false })).rejects.toThrow(
      'needs at least one file',
    );
    const unknown = { ...options, source: { ...options.source, wrong: true } };
    await expect(prepareBinding({ ...unknown, write: false })).rejects.toThrow();
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

it.each(['file', 'symbolic link'])(
  'writes nothing when the contract of a later binding is a handwritten %s',
  async (kind) => {
    const { cwd, options } = await project();
    try {
      const binding = (name: string) =>
        `.bind('${name}', external({ url: 'http://${name}' }), { source: ${JSON.stringify(options.source)} })`;
      await writeFile(
        join(cwd, 'tinfra.config.ts'),
        `import { tinfra } from ${JSON.stringify(resolve('packages/tinfra/src/index.ts'))}; import { external } from ${JSON.stringify(resources)};\nexport default tinfra${binding('first')}${binding('second')};\n`,
      );
      await mkdir(join(cwd, '.tinfra/second'), { recursive: true });
      const contract = join(cwd, '.tinfra/second/contract.ts');
      const handwritten = join(cwd, kind === 'file' ? '.tinfra/second/contract.ts' : 'mine.ts');
      await writeFile(handwritten, 'export const mine = 1;\n');
      if (kind !== 'file') await symlink(handwritten, contract);

      expect(await checkProjects({ cwd })).toContainEqual({
        project: 'second',
        stale: ['.tinfra/second/contract.ts'],
      });
      await expect(generateProjects({ cwd })).rejects.toThrow('.tinfra/second/contract.ts');
      expect(existsSync(join(cwd, '.tinfra/first'))).toBe(false);
      expect(await readFile(contract, 'utf8')).toBe('export const mine = 1;\n');
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  },
);
