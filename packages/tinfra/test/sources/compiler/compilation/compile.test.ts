import { Effect, Exit, Layer } from 'effect';
import { expect, it } from 'vitest';
import type { PortableHttpContract } from 'tinfra/codegen';
import {
  compile,
  type EffectContractImporter as ContractImporter,
} from '../../../../src/project/generation/compiler';
import { httpGenerator, type ContractGenerator } from '../../../../src/artifacts/compiler';
import { openApiImporter } from '../../../../src/sources/compiler/importers/openapi';
import { generateClient } from '../../../../src/artifacts';
import { resolve } from 'node:path';
import { DocumentLive, DocumentService } from '../../../../src/sources/compiler/documents';

const contract: PortableHttpContract = {
  version: 1,
  protocol: 'http',
  sources: [],
  schemas: [],
  operations: [],
};

const generator: ContractGenerator<PortableHttpContract, { readonly prefix: string }, Error> = {
  id: 'test-http',
  version: '1',
  generate: (value, options) =>
    Effect.succeed({ files: { 'contract.txt': options.prefix + value.protocol } }),
};

it('composes interchangeable importers with the same HTTP generator', async () => {
  const importer: ContractImporter<{ readonly name: string }, PortableHttpContract, Error> = {
    id: 'memory',
    version: '1',
    sourceFormat: 'test',
    requiredCapabilities: [],
    load: ({ name }) =>
      Effect.succeed({ contract, diagnostics: [{ code: 'TEST-001', message: name }] }),
  };
  const output = await Effect.runPromise(
    compile({
      importer,
      generator,
      input: { name: 'memory' },
      outputOptions: { prefix: 'generated:' },
    }),
  );
  expect(output.artifacts.files['contract.txt']).toBe('generated:http');
  expect(output.diagnostics[0]?.message).toBe('memory');
  const generated = await Effect.runPromise(
    compile({
      importer,
      generator: httpGenerator,
      input: { name: 'memory' },
      outputOptions: undefined,
    }),
  );
  expect(typeof generated.artifacts.files['runtime.ts']).toBe('string');
});

it.each(['raw', 'result', 'then'])('reserves no operationId for the client: %s', async (id) => {
  const input: PortableHttpContract = {
    version: 1,
    protocol: 'http',
    sources: [{ id: 'root0/api.json', sha256: 'a'.repeat(64) }],
    schemas: [],
    operations: [
      {
        id,
        method: 'GET',
        path: '/item',
        parameters: [],
        responses: [{ status: 200 }],
        source: 'root0/api.json',
        pointer: '/paths/~1item/get',
      },
    ],
  };
  const { files } = await generateClient(input);
  const operation = Object.entries(files).find(([path]) => path.endsWith(`/${id}.ts`));
  expect(operation?.[1]).toContain(`http.define({ ["${id}"]:`);
});

it('preserves an importer failure without invoking the generator', async () => {
  const failure = new Error('source unavailable');
  const importer: ContractImporter<string, PortableHttpContract, Error> = {
    id: 'failing',
    version: '1',
    sourceFormat: 'test',
    requiredCapabilities: [],
    load: () => Effect.fail(failure),
  };
  const result = await Effect.runPromise(
    Effect.flip(compile({ importer, generator, input: 'source', outputOptions: { prefix: '' } })),
  );
  expect(result).toBe(failure);
});

it('imports and generates the Go service contract through the typed pipeline', async () => {
  const root = resolve('tests/http/go-consumer/server');
  const result = await Effect.runPromise(
    Effect.provide(
      compile({
        importer: openApiImporter,
        generator: httpGenerator,
        input: { path: resolve(root, 'openapi.yaml'), roots: [root] },
        outputOptions: undefined,
      }),
      DocumentLive,
    ),
  );
  expect(result.contract.operations.map((operation) => operation.method)).toEqual([
    'POST',
    'GET',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'GET',
  ]);
  expect(result.contract.operations.find((operation) => operation.id === 'getUser')?.pointer).toBe(
    '/paths/~1users~1{id}/get',
  );
  expect(Object.keys(result.artifacts.files).some((name) => name.endsWith('/getUser.ts'))).toBe(
    true,
  );
  const create = result.contract.operations.find((operation) => operation.id === 'createItem');
  expect(create?.parameters).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: 'tags',
        in: 'query',
        required: false,
        style: 'form',
        explode: true,
      }),
      expect.objectContaining({ name: 'X-Trace', in: 'header', required: true }),
    ]),
  );
  expect(create?.requestBody).toEqual({
    required: true,
    schema: 'root0/openapi.yaml#/components/requestBodies/Item/content/application~1json/schema',
  });
  expect(
    result.contract.operations.find((operation) => operation.id === 'deleteItem')?.responses,
  ).toContainEqual({ status: 204 });
  const generatedAgain = await generateClient(result.contract);
  expect(generatedAgain.files).toEqual(result.artifacts.files);
});

it('allows an in-memory document service in the importer workflow', async () => {
  const document = {
    id: 'memory/api.json',
    path: '/memory/api.json',
    value: {
      openapi: '3.1.0',
      paths: Object.fromEntries(
        Array.from({ length: 21 }, (_, i) => [
          `/p${i}`,
          { get: { operationId: `op${i}`, responses: { 200: { description: 'ok' } } } },
        ]),
      ),
    },
  };
  const DocumentTest = Layer.succeed(DocumentService, {
    open: () =>
      Effect.succeed({
        load: async () => document,
        reference: async () => {
          throw new Error('No references in fixture');
        },
        sources: () => [{ id: document.id, sha256: '0'.repeat(64) }],
      }),
  });
  const result = await Effect.runPromise(
    Effect.provide(
      openApiImporter.load({ path: document.path, roots: [], limits: { operations: 21 } }),
      DocumentTest,
    ),
  );
  expect(result.contract.sources[0]?.id).toBe(document.id);
  expect(result.contract.operations).toHaveLength(21);
});

it('interrupts a cooperative importer and runs its cleanup', async () => {
  const started = new AbortController();
  const ready = new Promise<void>((complete) =>
    started.signal.addEventListener('abort', () => complete(), { once: true }),
  );
  const controller = new AbortController();
  let cleaned = false;
  const importer: ContractImporter<string, PortableHttpContract, never> = {
    id: 'waiting',
    version: '1',
    sourceFormat: 'test',
    requiredCapabilities: [],
    load: () =>
      Effect.callback(() => {
        started.abort();
        return Effect.sync(() => {
          cleaned = true;
        });
      }),
  };
  const result = Effect.runPromiseExit(
    compile({ importer, generator, input: 'input', outputOptions: { prefix: '' } }),
    { signal: controller.signal },
  );
  await ready;
  controller.abort();
  expect(Exit.isFailure(await result)).toBe(true);
  expect(cleaned).toBe(true);
});
