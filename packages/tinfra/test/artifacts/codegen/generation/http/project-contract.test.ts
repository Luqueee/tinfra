import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { expect, it, onTestFinished } from 'vitest';
import type { PortableHttpContract, PortableHttpOperation } from 'tinfra/codegen';
import { generateServiceContract } from '../../../../../src/artifacts/generation/http/project-contract';
import { http } from '../../../../../src/protocols/clients/http';
import { decodeContract } from '../../../../../src/artifacts/generation/http/portable';

const source = 'root0/api.go';
const schema = `${source}#/string`;
const header = (name: string, required: boolean) => ({
  name,
  required,
  in: 'header' as const,
  schema,
});
const operation = (
  id: string,
  parameters: PortableHttpOperation['parameters'],
  required?: boolean,
): PortableHttpOperation => ({
  id,
  method: 'POST',
  path: '/run',
  parameters,
  responses: [{ status: 200, schema }],
  source,
  pointer: `/${id}`,
  ...(required !== undefined && { requestBody: { required, schema } }),
});
const contract = (operations: readonly PortableHttpOperation[]): PortableHttpContract => ({
  version: 1,
  protocol: 'http',
  sources: [{ id: source, sha256: 'a'.repeat(64) }],
  schemas: [{ id: schema, source, pointer: '/string', schema: { type: 'string' } }],
  operations,
});

/** Writes both files inside the package, where `ajv` and `tinfra` resolve as for a consumer. */
async function written(input: PortableHttpContract) {
  const directory = await mkdtemp(resolve('packages/tinfra/.tinfra-contract-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'contracts'));
  const { module, declarations } = await generateServiceContract('api', input);
  await writeFile(join(directory, 'contracts/api.mjs'), module);
  await writeFile(join(directory, 'contracts/api.d.mts'), declarations);
  return directory;
}

async function listening() {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url} ${String(request.headers['x-token'])}`);
    const status = request.url?.startsWith('/users/missing') ? 404 : 200;
    response.writeHead(request.url === '/users/teapot' ? 418 : status, {
      'content-type': 'application/json',
    });
    response.end(JSON.stringify(request.url === '/users/number' ? 1 : 'found'));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(() => void server.close());
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing address');
  return { requests, url: `http://127.0.0.1:${address.port}` };
}

const users: PortableHttpOperation = {
  ...operation('getUser', [
    { name: 'id', in: 'path', required: true, schema },
    { name: 'tag', in: 'query', required: false, schema, style: 'form', explode: true },
    header('X-Token', false),
  ]),
  method: 'GET',
  path: '/users/{id}',
  responses: [
    { status: 404, schema },
    { status: 200, schema },
  ],
};
const create: PortableHttpOperation = {
  ...operation('create', [], true),
  path: '/users',
  responses: [{ status: 200 }],
};

it('generates a module that sends, validates and reports as a manual contract does', async () => {
  const directory = await written(contract([users, create]));
  const server = await listening();
  const client = await http.bindGenerated()(
    { url: server.url },
    { binding: 'api', outputRoot: '.', outputProject: directory },
  );
  const call = (name: string, input?: unknown): unknown => {
    if (typeof client !== 'object' || !client) throw new Error('Missing client');
    const handle: unknown = Reflect.get(client, name);
    if (typeof handle !== 'object' || !handle || !('call' in handle)) throw new Error(name);
    if (typeof handle.call !== 'function') throw new Error(name);
    return Reflect.apply(handle.call, handle, input === undefined ? [] : [input]);
  };
  await expect(
    call('getUser', { path: { id: 'a/b' }, query: { tag: 'x y' }, headers: { 'X-Token': 't' } }),
  ).resolves.toBe('found');
  expect(server.requests).toEqual(['GET /users/a%2Fb?tag=x%20y t']);
  await expect(call('getUser', { path: { id: 1 } })).rejects.toThrow();
  await expect(call('getUser', { path: { id: 'a' }, query: { other: 'x' } })).rejects.toThrow();
  await expect(call('create', {})).rejects.toThrow();
  expect(server.requests).toHaveLength(1);
  await expect(call('getUser', { path: { id: 'missing' } })).rejects.toThrow('404');
  await expect(call('getUser', { path: { id: 'teapot' } })).rejects.toThrow('418');
  await expect(call('getUser', { path: { id: 'number' } })).rejects.toThrow();
});

it('needs only `tinfra` installed, with nothing hoisted next to it', async () => {
  const consumer = await mkdtemp(join(tmpdir(), 'tinfra-isolated-consumer-')); // Outside the workspace.
  onTestFinished(() => rm(consumer, { recursive: true, force: true }));
  await mkdir(join(consumer, 'node_modules'));
  await symlink(resolve('packages/tinfra'), join(consumer, 'node_modules/tinfra'), 'dir');
  expect(() => createRequire(join(consumer, 'x.js')).resolve('ajv')).toThrow();
  const { module } = await generateServiceContract('api', contract([users]));
  await writeFile(join(consumer, 'api.mjs'), module);
  await writeFile(
    join(consumer, 'check.mjs'),
    `import { contract } from './api.mjs';
const { path } = contract.getUser.input;
const issues = async (id) => (await path['~standard'].validate({ id })).issues?.length ?? 0;
console.log(JSON.stringify([await issues('a'), await issues(1)]));
`,
  );
  const output = execFileSync(process.execPath, ['check.mjs'], { cwd: consumer, encoding: 'utf8' });
  expect(JSON.parse(output)).toEqual([0, 1]);
});

it(
  'declares types that accept the declared inputs and reject the others',
  { timeout: 30_000 },
  async () => {
    const directory = await written(contract([users, create]));
    const consumer = join(directory, 'consumer.mts');
    await writeFile(
      consumer,
      `import { http } from '../src/protocols/clients/http';
import { contract } from './contracts/api.mjs';
const client = http.client({ baseUrl: 'http://x', contract });
const found: string = await client.getUser.call({ path: { id: 'a' } });
await client.getUser.call({ path: { id: 'a' }, query: { tag: 'b' }, headers: { 'X-Token': 't' } });
await client.create.call({ body: 'x' });
// @ts-expect-error -- a path parameter is a string
await client.getUser.call({ path: { id: 1 } });
// @ts-expect-error -- the body is required
await client.create.call({});
export { found };`,
    );
    const program = ts.createProgram([consumer], {
      strict: true,
      noEmit: true,
      skipLibCheck: false,
      types: ['node'],
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.Preserve,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    });
    const found = ts
      .getPreEmitDiagnostics(program)
      .filter((item) => !item.file || item.file.fileName.startsWith(directory))
      .map((item) => ts.flattenDiagnosticMessageText(item.messageText, ' '));
    expect(found).toEqual([]);
  },
);

it('is deterministic, carries the ownership header and drops only descriptive keywords', async () => {
  const first = await generateServiceContract('api', contract([users, create]));
  expect(first).toEqual(await generateServiceContract('api', contract([create, users])));
  for (const text of [first.module, first.declarations])
    expect(text.startsWith('// Generated by tinfra for "api"; do not edit.\n')).toBe(true);
  const documented: PortableHttpContract = {
    ...contract([create]),
    schemas: [
      {
        id: schema,
        source,
        pointer: '/string',
        schema: {
          type: 'object',
          title: 'Named',
          description: 'long text',
          properties: {
            description: { type: 'string', description: 'a field named like a keyword' },
          },
          required: ['description'],
        },
      },
    ],
  };
  const { module, declarations } = await generateServiceContract('api', documented);
  expect(module).not.toContain('long text');
  expect(module).toContain('"properties":{"description":{"type":"string"}}');
  expect(declarations).toContain('long text');
});

it('rejects invalid project operations with the operation id', async () => {
  const base = operation('invalid', []);
  for (const invalid of [
    { ...base, method: 'DELETE' as const, requestBody: { required: true, schema } },
    { ...base, path: '/users/{id}' },
    { ...base, path: '/users/../x' },
    { ...base, path: '/users//x' },
    {
      ...base,
      path: '/users/{id}/{id}',
      parameters: [{ name: 'id', in: 'path' as const, required: true, schema }],
    },
    { ...base, method: 'GET' as const, requestBody: { required: true, schema } },
    { ...base, parameters: [header('X', true), header('x', false)] },
  ]) {
    await expect(generateServiceContract('api', contract([invalid]))).rejects.toThrow('api');
  }
  expect(() =>
    decodeContract(
      {
        ...contract([base]),
        operations: [
          {
            ...base,
            parameters: [{ name: 'q', in: 'query', required: false, schema, style: 'deepObject' }],
          },
        ],
      },
      true,
    ),
  ).toThrow('invalid');
  expect(() =>
    decodeContract(
      {
        ...contract([base]),
        operations: [
          { ...base, parameters: [{ name: 'session', in: 'cookie', required: false, schema }] },
        ],
      },
      true,
    ),
  ).toThrow('invalid');
});

it('names the binding when a contract is unsupported', async () => {
  const invalid: PortableHttpOperation = {
    ...operation('bad', []),
    method: 'GET',
    requestBody: { required: true, schema },
  };
  await expect(generateServiceContract('broken-api', contract([invalid]))).rejects.toThrow(
    'broken-api',
  );
});
