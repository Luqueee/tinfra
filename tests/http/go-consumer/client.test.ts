import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Schema } from 'effect';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { http, HttpStatusError, HttpValidationError } from 'tinfra/protocols';
import { artifacts, importOpenApi, generateClient } from 'tinfra/codegen';
import type { StandardSchemaV1 } from '@standard-schema/spec';

const responseSchema: StandardSchemaV1<unknown, { readonly id: string; readonly name: string }> = {
  '~standard': {
    version: 1,
    vendor: 'tinfra-go-conformance',
    validate(value) {
      if (typeof value !== 'object' || value === null)
        return { issues: [{ message: 'Expected user object' }] };
      if (
        !('id' in value) ||
        typeof value.id !== 'string' ||
        !('name' in value) ||
        typeof value.name !== 'string'
      ) {
        return { issues: [{ message: 'Expected string id and name' }] };
      }
      return { value: { id: value.id, name: value.name } };
    },
  },
};

let server: ChildProcess | undefined;
let baseUrl = '';
let fixtureDirectory = '';

async function reservePort(): Promise<number> {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  if (!address || typeof address === 'string') throw new Error('Could not reserve a fixture port');
  listener.close();
  await once(listener, 'close');
  return address.port;
}

function bundleGeneratedOperations(
  files: Readonly<Record<string, string>>,
  directory: string,
): void {
  for (const name of [
    'getUser',
    'getItem',
    'createItem',
    'replaceItem',
    'updateItem',
    'deleteItem',
  ]) {
    const operation = Object.keys(files).find((path) => path.endsWith(`/${name}.ts`));
    if (!operation) throw new Error(`Generated Go fixture has no operation ${name}`);
    execFileSync('bun', [
      'build',
      join(directory, operation),
      '--target=node',
      '--packages=external',
      '--outfile',
      join(directory, `${name}.mjs`),
    ]);
  }
}

function checkGeneratedTypes(files: Readonly<Record<string, string>>, directory: string): void {
  const operation = Object.keys(files).find((path) => path.endsWith('/createItem.ts'));
  if (!operation) throw new Error('Generated Go fixture has no createItem operation');
  const source = join(directory, 'consumer-types.ts');
  const prefix = `import { createClient } from './${operation.slice(0, -3)}';
const client = createClient({ baseUrl: 'http://localhost:8080' });
`;
  const compiler = fileURLToPath(new URL('../../../node_modules/.bin/tsc', import.meta.url));
  const options = [
    '--ignoreConfig',
    '--noEmit',
    '--strict',
    '--skipLibCheck',
    '--module',
    'esnext',
    '--moduleResolution',
    'bundler',
    '--target',
    'esnext',
    source,
  ];
  writeFileSync(
    source,
    `${prefix}
void client.createItem({ path: { scope: 'test', id: 'item' }, headers: { 'X-Trace': 'value' }, body: { name: 'ok' } });
`,
  );
  execFileSync(compiler, options, { stdio: 'inherit' });
  writeFileSync(
    source,
    `${prefix}
void client.createItem({ headers: { 'X-Trace': 'value' }, body: { name: 'ok' } });
void client.createItem({ path: { scope: 'test', id: 1 }, headers: { 'X-Trace': 'value' }, body: { name: 'ok' } });
`,
  );
  const invalid = spawnSync(compiler, options, { encoding: 'utf8' });
  expect(invalid.status).not.toBe(0);
  expect(invalid.stdout).toContain('TS2345');
  expect(invalid.stdout).toContain('TS2322');
}

async function executeGoConformance(): Promise<void> {
  const contract = http.define({
    getUser: {
      method: 'GET',
      path: '/users/:id',
      params: {
        '~standard': {
          version: 1,
          vendor: 'tinfra-go-conformance',
          validate(value: unknown) {
            if (
              typeof value === 'object' &&
              value !== null &&
              'id' in value &&
              typeof value.id === 'string' &&
              /^[a-z0-9-]+$/.test(value.id)
            ) {
              return { value: { id: value.id } };
            }
            return { issues: [{ message: 'Expected id' }] };
          },
        },
      },
      response: responseSchema,
    },
  });
  const client = http.client({ baseUrl, contract });
  const fixture = fileURLToPath(new URL('./server/', import.meta.url));
  const generatedDirectory = mkdtempSync(
    fileURLToPath(new URL('../../../packages/tinfra/generated-', import.meta.url)),
  );
  try {
    const imported = await importOpenApi(join(fixture, 'openapi.yaml'), { roots: [fixture] });
    const { files } = await generateClient(imported);
    await artifacts.write(
      { files, generator: 'go-consumer', dependencies: {}, sources: imported.sources },
      generatedDirectory,
    );
    bundleGeneratedOperations(files, generatedDirectory);
    checkGeneratedTypes(files, generatedDirectory);
    const runner = join(generatedDirectory, 'runner.mjs');
    writeFileSync(
      runner,
      `
        import assert from 'node:assert/strict';
        import { HttpStatusError, HttpValidationError } from 'tinfra/protocols';
        import { createClient } from './getUser.mjs';
        import { createClient as createItem } from './createItem.mjs';
        import { createClient as getItem } from './getItem.mjs';
        import { createClient as replaceItem } from './replaceItem.mjs';
        import { createClient as updateItem } from './updateItem.mjs';
        import { createClient as deleteItem } from './deleteItem.mjs';
        const client = createClient({ baseUrl: ${JSON.stringify(baseUrl)} });
        assert.deepEqual(await client.getUser({ id: 'user-42' }), { id: 'user-42', name: 'Ada' });
        await assert.rejects(() => client.getUser({ id: 'malformed' }), HttpValidationError);
        await assert.rejects(() => client.getUser({ id: 'missing' }), HttpStatusError);
        await assert.rejects(() => client.getUser({ id: 'INVALID' }), HttpValidationError);
        const path = { scope: 'generated', id: 'unicodé /?#' };
        const headers = { 'X-Trace': 'generated-trace' };
        const create = createItem({ baseUrl: ${JSON.stringify(baseUrl)} });
        const created = await create.createItem({
          path, headers, query: { tags: ['a/b', 'ñ &'] }, body: { name: 'first' },
        });
        assert.equal(created.item.name, 'first');
        assert.deepEqual(created.request.query.tags, ['a/b', 'ñ &']);
        assert.deepEqual(created.request.headers['X-Trace'], ['generated-trace']);
        const get = getItem({ baseUrl: ${JSON.stringify(baseUrl)} });
        assert.equal((await get.getItem({ path, headers })).item.name, 'first');
        const replace = replaceItem({ baseUrl: ${JSON.stringify(baseUrl)} });
        assert.equal((await replace.replaceItem({ path, body: { name: 'second' } })).item.name, 'second');
        const update = updateItem({ baseUrl: ${JSON.stringify(baseUrl)} });
        assert.equal((await update.updateItem({ path, body: { name: 'third' } })).item.name, 'third');
        const remove = deleteItem({ baseUrl: ${JSON.stringify(baseUrl)} });
        assert.equal((await remove.result.deleteItem({ path })).status, 204);
        assert.equal((await get.result.getItem({ path, headers })).status, 404);
      `,
    );
    execFileSync('node', [runner]);
    await expect(client.call('getUser', { id: 'user-42' })).resolves.toEqual({
      id: 'user-42',
      name: 'Ada',
    });
    await expect(client.call('getUser', { id: 'malformed' })).rejects.toBeInstanceOf(
      HttpValidationError,
    );
    await expect(client.call('getUser', { id: 'missing' })).rejects.toBeInstanceOf(HttpStatusError);
    await expect(client.call('getUser', { id: 'INVALID' })).rejects.toBeInstanceOf(
      HttpValidationError,
    );
  } finally {
    rmSync(generatedDirectory, { recursive: true, force: true });
  }

  const missing = await client.get('/missing');
  expect(missing.status).toBe(404);
  expect(await missing.text()).toContain('not found');
}
async function exerciseMethods(): Promise<void> {
  const path = Schema.toStandardSchemaV1(
    Schema.Struct({ scope: Schema.String, id: Schema.String }),
  );
  const query = Schema.toStandardSchemaV1(
    Schema.Struct({
      tags: Schema.Array(Schema.String),
      zero: Schema.Number,
      flag: Schema.Boolean,
      empty: Schema.String,
      optional: Schema.optionalKey(Schema.String),
    }),
  );
  const headers = Schema.toStandardSchemaV1(Schema.Struct({ 'x-trace': Schema.String }));
  const body = Schema.toStandardSchemaV1(Schema.Struct({ name: Schema.String }));
  const response = Schema.toStandardSchemaV1(Schema.Unknown);
  const endpoint = '/fixture/:scope/items/:id';
  const contract = http.define({
    create: {
      method: 'POST',
      path: endpoint,
      input: { path, query, headers, body },
      response,
      responses: { 201: response, 400: response, 409: response },
    },
    getItem: {
      method: 'GET',
      path: endpoint,
      input: { path },
      response,
      responses: { 200: response, 404: response },
    },
    replace: {
      method: 'PUT',
      path: endpoint,
      input: { path, body },
      response,
      responses: { 200: response },
    },
    modify: {
      method: 'PATCH',
      path: endpoint,
      input: { path, body },
      response,
      responses: { 200: response },
    },
    remove: {
      method: 'DELETE',
      path: endpoint,
      input: { path },
      responses: { 204: undefined, 404: response },
    },
  });
  const client = http.client({ baseUrl, contract });
  const key = { scope: 'wire', id: 'unicodé /?#' };
  const created = await client.call('create', {
    path: key,
    query: { tags: ['a/b', 'ñ &'], zero: 0, flag: false, empty: '' },
    headers: { 'x-trace': 'trace-value' },
    body: { name: 'first' },
  });
  expect(created).toMatchObject({
    item: { name: 'first' },
    request: {
      method: 'POST',
      path: '/fixture/wire/items/unicod%C3%A9%20%2F%3F%23',
      query: { tags: ['a/b', 'ñ &'], zero: ['0'], flag: ['false'], empty: [''] },
      headers: { 'X-Trace': ['trace-value'], 'Content-Type': ['application/json'] },
      body: '{"name":"first"}',
    },
  });
  await expect(client.call('getItem', { path: key })).resolves.toMatchObject({
    item: { name: 'first' },
  });
  await expect(
    client.call('replace', { path: key, body: { name: 'second' } }),
  ).resolves.toMatchObject({
    item: { name: 'second' },
  });
  await expect(
    client.call('modify', { path: key, body: { name: 'third' } }),
  ).resolves.toMatchObject({
    item: { name: 'third' },
  });
  const removed = await client.result('remove', { path: key });
  expect(removed).toMatchObject({ ok: true, status: 204, data: undefined });
  const missing = await client.result('getItem', { path: key });
  expect(missing).toMatchObject({ ok: false, status: 404, data: { code: 'not_found' } });
}

async function exerciseNegativeRequests(): Promise<void> {
  const path = Schema.toStandardSchemaV1(Schema.Struct({ scope: Schema.String }));
  const body = Schema.toStandardSchemaV1(Schema.Struct({ name: Schema.String }));
  const response = Schema.toStandardSchemaV1(Schema.Unknown);
  const client = http.client({
    baseUrl,
    contract: http.define({
      inspect: {
        method: 'POST',
        path: '/fixture/:scope/inspect/input',
        input: { path, body },
        response,
        responses: { 200: response },
      },
      unsafe: {
        method: 'GET',
        path: '/fixture/:scope/unsafe-number',
        input: { path },
        response,
        responses: { 200: response },
      },
      delay: {
        method: 'GET',
        path: '/fixture/:scope/delay',
        input: { path },
        response,
        responses: { 200: response },
      },
    }),
  });
  const raw = await client.raw(
    'inspect',
    { path: { scope: 'negative' }, body: { name: 42 } },
    { validateRequest: false },
  );
  expect(raw.requestValidation).toBe('skipped');
  expect(raw.responseValidation).toMatchObject({
    ok: true,
    data: { body: '{"name":42}' },
  });
  await expect(client.call('unsafe', { path: { scope: 'negative' } })).rejects.toThrow();
  const controller = new AbortController();
  const pending = client.call(
    'delay',
    { path: { scope: 'negative' } },
    { signal: controller.signal },
  );
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
}
describe('Go HTTP conformance', () => {
  beforeAll(async () => {
    const port = await reservePort();
    baseUrl = `http://127.0.0.1:${port}/`;
    fixtureDirectory = mkdtempSync(join(tmpdir(), 'tinfra-go-'));
    const executable = join(fixtureDirectory, 'http-fixture');
    const build = spawnSync('go', ['build', '-o', executable, '.'], {
      cwd: new URL('./server/', import.meta.url),
      encoding: 'utf8',
    });
    if (build.status !== 0) throw new Error(`Go fixture build failed: ${build.stderr}`);
    server = spawn(executable, {
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    if (!server.stdout) throw new Error('Go fixture stdout is unavailable');
    const result: unknown = await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'exit').then(() => {
        throw new Error('Go HTTP fixture exited before becoming ready');
      }),
    ]);
    if (
      !Array.isArray(result) ||
      !(result[0] instanceof Buffer) ||
      !result[0].toString().startsWith('READY ')
    ) {
      throw new Error('Go HTTP fixture did not report readiness');
    }
  }, 35_000);

  afterAll(async () => {
    if (server && server.exitCode === null) {
      const exited = once(server, 'exit');
      server.kill('SIGTERM');
      await exited;
    }
    if (fixtureDirectory) rmSync(fixtureDirectory, { recursive: true, force: true });
  });
  it('executes a typed GET contract against the real Go producer', executeGoConformance, 35_000);
  it(
    'serializes every method against the Go server and preserves declared responses',
    exerciseMethods,
  );
  it(
    'exposes deliberate invalid requests, unsafe numbers and cancellation',
    exerciseNegativeRequests,
  );
});
