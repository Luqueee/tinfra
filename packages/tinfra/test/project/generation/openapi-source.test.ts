import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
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
    expect(await prepareBinding({ ...options, write: false })).toEqual([
      '.tinfra/contracts/api.d.mts',
      '.tinfra/contracts/api.mjs',
    ]);
    await prepareBinding({ ...options, write: true });
    const file = join(cwd, '.tinfra/contracts/api.d.mts');
    const generated = await readFile(file, 'utf8');
    expect(generated).toContain('"things"');
    expect(generated).toContain('"users"');
    expect(generated.match(/export interface Schemas /g)).toHaveLength(1);
    expect(await prepareBinding({ ...options, write: false })).toEqual([]);

    await writeFile(
      join(cwd, 'api/common.yaml'),
      'Id:\n  type: string\nThing:\n  type: object\n  properties:\n    id:\n      $ref: "#/Id"\n    name:\n      type: string\n  required: [id]\n',
    );
    expect(await prepareBinding({ ...options, write: false })).toEqual([
      '.tinfra/contracts/api.d.mts',
      '.tinfra/contracts/api.mjs',
    ]);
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
      await mkdir(join(cwd, '.tinfra/contracts'), { recursive: true });
      const contract = join(cwd, '.tinfra/contracts/second.mjs');
      const handwritten = kind === 'file' ? contract : join(cwd, 'mine.ts');
      await writeFile(handwritten, 'export const mine = 1;\n');
      if (kind !== 'file') await symlink(handwritten, contract);

      expect(await checkProjects({ cwd })).toContainEqual({
        project: 'second',
        stale: ['.tinfra/contracts/second.d.mts', '.tinfra/contracts/second.mjs'],
      });
      await expect(generateProjects({ cwd })).rejects.toThrow('.tinfra/contracts/second.mjs');
      expect(existsSync(join(cwd, '.tinfra/contracts/first.mjs'))).toBe(false);
      expect(await readFile(contract, 'utf8')).toBe('export const mine = 1;\n');
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  },
);

// Each change below must be seen by the next check: nothing about these documents is cached.
const schemaRef = (file: string) => `{ $ref: ${JSON.stringify(file)} }`;

async function graph() {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-openapi-graph-'));
  const cwd = join(root, 'project');
  await mkdir(join(cwd, 'api/node_modules/dep'), { recursive: true });
  const response = { description: 'ok', content: { 'application/json': { schema: {} } } };
  const spec = {
    openapi: '3.1.0',
    paths: { '/user': { get: { operationId: 'user', responses: { 200: response } } } },
  };
  response.content['application/json'].schema = { $ref: './model.yaml' };
  await writeFile(join(cwd, 'api/openapi.json'), JSON.stringify(spec));
  await writeFile(
    join(cwd, 'api/model.yaml'),
    `type: object\nproperties:\n  name: ${schemaRef('./user.schema')}\n  tag: ${schemaRef('./alias.yaml')}\n  dep: ${schemaRef('./node_modules/dep/id.yaml')}\n`,
  );
  await writeFile(join(cwd, 'api/user.schema'), 'type: string\n');
  await writeFile(join(cwd, 'api/text.yaml'), 'type: string\n');
  await writeFile(join(cwd, 'api/count.yaml'), 'type: integer\n');
  await writeFile(join(cwd, 'api/node_modules/dep/id.yaml'), 'type: string\n');
  await writeFile(join(root, 'outside.yaml'), 'type: string\n');
  await symlink('text.yaml', join(cwd, 'api/alias.yaml'));
  const options = {
    cwd,
    name: 'api',
    source: { kind: 'openapi', files: ['api/openapi.json'], roots: ['api'] },
    registry: new Map([['openapi', openApiSourceAdapter]]),
    signal: new AbortController().signal,
  };
  const api = (file: string) => join(cwd, 'api', file);
  return { root, api, options };
}

type Change = (api: (file: string) => string) => Promise<unknown>;

const replace = async (file: string, from: string, to: string) =>
  writeFile(file, (await readFile(file, 'utf8')).replace(from, to));

const keepingTime = async (file: string, content: string) => {
  const { atime, mtime } = await stat(file);
  await writeFile(file, content);
  await utimes(file, atime, mtime);
};

const retarget = async (link: string, target: string) => {
  await rm(link);
  await symlink(target, link);
};

const stale: [string, Change][] = [
  ['a transitive document', (api) => writeFile(api('user.schema'), 'type: boolean\n')],
  ['same size and time', (api) => keepingTime(api('user.schema'), 'type: number\n')],
  ['a removed reference', (api) => replace(api('model.yaml'), schemaRef('./user.schema'), '{}')],
  ['a redirected reference', (api) => replace(api('model.yaml'), 'user.schema', 'count.yaml')],
  ['a retargeted alias', (api) => retarget(api('alias.yaml'), 'count.yaml')],
  ['a dependency', (api) => writeFile(api('node_modules/dep/id.yaml'), 'type: integer\n')],
];

const invalid: [string, Change, string][] = [
  ['a missing document', (api) => rm(api('user.schema')), 'user.schema'],
  [
    'a path leaving the root',
    (api) => replace(api('model.yaml'), './user.schema', '../../outside.yaml'),
    'outside permitted roots',
  ],
  [
    'an alias leaving the root',
    (api) => retarget(api('alias.yaml'), '../../outside.yaml'),
    'outside permitted roots',
  ],
];

it.each(stale)('reports the contract stale after %s changes', async (_name, change) => {
  const { root, api, options } = await graph();
  try {
    await prepareBinding({ ...options, write: true });
    expect(await prepareBinding({ ...options, write: false })).toEqual([]);
    await change(api);
    expect(await prepareBinding({ ...options, write: false })).toEqual([
      '.tinfra/contracts/api.d.mts',
      '.tinfra/contracts/api.mjs',
    ]);
    await prepareBinding({ ...options, write: true });
    expect(await prepareBinding({ ...options, write: false })).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.each(invalid)('fails instead of reusing a contract after %s', async (_name, change, reason) => {
  const { root, api, options } = await graph();
  try {
    await prepareBinding({ ...options, write: true });
    await change(api);
    await expect(prepareBinding({ ...options, write: false })).rejects.toThrow(reason);
    await expect(prepareBinding({ ...options, write: true })).rejects.toThrow(reason);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
