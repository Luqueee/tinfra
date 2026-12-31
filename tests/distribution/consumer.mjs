import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineHttpContract as facadeContract, defineHttpContract, createHttpClient } from 'tinfra';
import { playwright, puppeteer } from 'tinfra/engines';
import {
  web,
  http,
  HttpResponseParseError,
  HttpStatusError,
  HttpValidationError,
} from 'tinfra/protocols';
import {
  artifacts,
  importOpenApi,
  generateClient,
  generateClient as codegenGenerate,
  generateOpenApi,
  generateServiceContract,
  importers,
  SourceError,
  ContractAssemblyError,
} from 'tinfra/codegen';
import {
  contracts,
  conformance,
  sourceAdapters,
  defineSourceAdapter,
  digests,
} from 'tinfra/adapters';
import { inspect, ProjectError, manifest, probe, validate, workspace, write } from '@tinfra/kit';

assert.equal(typeof defineSourceAdapter, 'function');
assert.equal(sourceAdapters.fiber.kind, 'fiber');
assert.equal(sourceAdapters.gin.kind, 'gin');
assert.equal(sourceAdapters.express.kind, 'express');
assert.equal(sourceAdapters.fastify.kind, 'fastify');
assert.deepEqual(contracts.parseRoute('/users/:id'), { params: ['id'], template: '/users/{id}' });
assert.equal(contracts.parseRoute('/users/*'), undefined);
assert.match(contracts.validateSelections([{ id: 'raw', path: '/x' }]) ?? '', /raw/);
assert.equal(
  digests.sha256('abc'),
  'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
);
assert.equal(typeof digests.tree, 'function');
const located = { file: 'app.mjs', schema: { type: 'string' } };
const getUser = {
  id: 'getUser',
  method: 'GET',
  path: '/users/{id}',
  file: 'app.mjs',
  pointer: '/x/1',
  parameters: [{ ...located, pointer: '/x/1/id', name: 'id', in: 'path', required: true }],
  responses: [{ ...located, pointer: '/x/1/200', status: 200 }],
};
const appSources = [{ file: 'app.mjs', sha256: digests.sha256('app') }];
assert.equal(
  contracts.assembleHttp({ sources: appSources, operations: [getUser] }).operations[0]?.path,
  '/users/{id}',
);
assert.throws(
  () =>
    contracts.assembleHttp({ sources: appSources, operations: [{ ...getUser, parameters: [] }] }),
  ContractAssemblyError,
);
const informational = {
  ...contracts.assembleHttp({ sources: appSources, operations: [getUser] }).operations[0],
  responses: [{ status: 100 }, { status: 200 }],
};
assert.throws(() => contracts.validateHttp([informational]), ContractAssemblyError);
contracts.validateHttp([informational], { strict: false });
assert.equal(facadeContract, defineHttpContract);
assert.throws(() => createRequire(import.meta.url).resolve('@tinfra/contracts'), {
  code: 'MODULE_NOT_FOUND',
});
assert.equal(typeof (await inspect('.')).classification.kind, 'string');
assert.equal(typeof web.launch, 'function');
assert.equal(playwright().name, 'playwright');
assert.equal(puppeteer().name, 'puppeteer');
assert.equal(typeof conformance.web, 'function');
for (const value of [
  manifest.plan,
  manifest.ref,
  manifest.secret,
  validate,
  write,
  probe,
  workspace,
])
  assert.equal(typeof value, 'function');
assert.deepEqual(
  validate(
    manifest
      .plan()
      .container('db', {
        image: 'redis:7',
        endpoints: { cache: { protocol: 'redis', port: 6379 } },
      })
      .service('api', {
        command: ['x'],
        listen: { env: 'PORT' },
        env: { D: manifest.ref('db', 'cache'), T: manifest.secret('T') },
        ready: { type: 'tcp' },
      }),
  ),
  [],
);
assert.equal(validate(manifest.plan())[0]?.code, 'empty-manifest');
assert.equal(new ProjectError('c', 'm', 'h').code, 'c');
assert.equal(http.client, createHttpClient);
assert.equal(http.define, defineHttpContract);
const failure = new Response('', { status: 500 });
assert.equal(new HttpStatusError(failure).response, failure);
assert.equal(new HttpResponseParseError(failure, 'invalid').cause, 'invalid');
assert.equal(new HttpValidationError('response', []).phase, 'response');
const schema = {
  '~standard': {
    version: 1,
    vendor: 'consumer',
    validate: (/** @type {unknown} */ value) => ({ value }),
  },
};
const contract = defineHttpContract({
  message: { method: 'GET', path: '/message', response: schema },
});
const client = http.client({
  baseUrl: 'http://example.test/',
  contract,
  fetch: async () => Response.json({ message: 'ok' }),
});
assert.deepEqual(await client.call('message'), { message: 'ok' });

const directory = fileURLToPath(new URL('./consumer-artifacts/', import.meta.url));
mkdirSync(directory);
try {
  const document = `${directory}contract.json`;
  copyFileSync(new URL('./consumer-openapi.json', import.meta.url), document);
  const imported = await importOpenApi(document, { roots: [directory] });
  assert.match(await generateServiceContract('checkout', imported), /generated<Client>/);
  await assert.rejects(
    () =>
      importers.fiber.load({
        root: directory,
        analyzer: `${directory}missing-binary`,
        operations: [{ id: 'check', path: '/check' }],
      }),
    SourceError,
  );
  await assert.rejects(
    () =>
      importers.gin.load({
        root: directory,
        analyzer: `${directory}missing-binary`,
        operations: [{ id: 'check', path: '/check' }],
      }),
    SourceError,
  );
  await assert.rejects(
    () =>
      importers.express.load({
        root: directory,
        entry: 'missing.mjs',
        operation: { id: 'check', path: '/check' },
      }),
    SourceError,
  );
  await assert.rejects(
    () =>
      importers.fastify.load({
        root: directory,
        entry: 'missing.mjs',
        operations: [{ id: 'check', path: '/check' }],
      }),
    SourceError,
  );
  assert.equal(imported.protocol, 'http');
  assert.deepEqual(await codegenGenerate(imported), await generateClient(imported));
  const emitted = generateOpenApi(imported, 'consumer').files['openapi.yaml'];
  assert.match(emitted ?? '', /^openapi: 3\.1\.0/);
  assert.equal(generateOpenApi(imported, 'consumer').files['openapi.yaml'], emitted);
  const bundled = contracts.bundleSchemas(imported.schemas);
  assert.deepEqual(bundled, contracts.jsonSchemaCodec.bundleSchemas(imported.schemas));
  assert.equal(bundled.names.size, imported.schemas.length);
  const generated = await generateClient(imported);
  const operation = Object.keys(generated.files).find((path) => path.endsWith('/getUser.ts'));
  const createOperation = Object.keys(generated.files).find((path) =>
    path.endsWith('/createUser.ts'),
  );
  assert.ok(createOperation);
  assert.ok(operation);
  const plan = {
    files: generated.files,
    generator: 'consumer',
    dependencies: {},
    sources: imported.sources,
  };
  const missing = await artifacts.check(plan, directory);
  assert.deepEqual(
    new Set(missing),
    new Set([...Object.keys(generated.files), 'tinfra-manifest.json']),
  );
  await artifacts.write(plan, directory);
  assert.deepEqual(await artifacts.check(plan, directory), []);

  // Bundle the generated TypeScript so both Node and Bun execute the same artifact.
  const bundle = `${directory}client.mjs`;
  execFileSync('bun', [
    'build',
    `${directory}${operation}`,
    '--target=node',
    '--packages=external',
    '--outfile',
    bundle,
  ]);
  execFileSync('bun', [
    'build',
    `${directory}${createOperation}`,
    '--target=node',
    '--packages=external',
    '--outfile',
    `${directory}create.mjs`,
  ]);
  // The generated module only exists at runtime, so load it in a separate consumer.
  const runner = `${directory}runner.mjs`;
  copyFileSync(new URL('./consumer-runner.mjs.txt', import.meta.url), runner);
  execFileSync(process.execPath, [runner, pathToFileURL(bundle).href]);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
