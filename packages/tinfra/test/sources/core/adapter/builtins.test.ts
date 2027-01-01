import { cp, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import {
  openApiSourceAdapter,
  typespecSourceAdapter,
} from '../../../../src/project/generation/adapters';
import { conformance } from '../../../../src/runtime/adapters/groups';
import type { SourceAdapterConformanceOptions } from '../../../../src/runtime/adapters/source-suite';
import { expressSourceAdapter, fastifySourceAdapter } from '../../../../src/sources/ts';
import { fiberSourceAdapter, ginSourceAdapter } from '../../../../src/sources/go';

const path = (relative: string) =>
  fileURLToPath(new URL(`../../../../${relative}`, import.meta.url));

const replace = (file: string, from: string, to: string) => async (cwd: string) => {
  const content = await readFile(join(cwd, file), 'utf8');
  if (!content.includes(from)) throw new Error(`${file} does not contain ${from}`);
  await writeFile(join(cwd, file), content.replace(from, to));
};

const write = (files: Readonly<Record<string, string>>, source: unknown) => async (cwd: string) => {
  for (const [file, content] of Object.entries(files)) await writeFile(join(cwd, file), content);
  return source;
};

const document = (version: string) => `openapi: ${version}
info: { title: Pets, version: '1' }
paths:
  /pets:
    get:
      operationId: list
      responses:
        '200':
          description: ok
          content: { application/json: { schema: { type: string } } }
`;
const openapi = { kind: 'openapi', files: ['api.yaml'] };

const typespecSource = { kind: 'typespec', entry: 'main.tsp' };
const typespec = (text: string) => async (cwd: string) => {
  // An empty `node_modules` also keeps Bun from installing a missing package on resolve.
  await mkdir(join(cwd, 'node_modules'));
  await symlink(path('node_modules/@typespec'), join(cwd, 'node_modules/@typespec'));
  return write({ 'main.tsp': text }, typespecSource)(cwd);
};
const service = `import "@typespec/http";
using Http;

@service
namespace Pets;

model Pet {
  name: string;
}

@route("/pets")
@get op list(): Pet;
`;

const express = async (cwd: string) => {
  for (const file of ['app.mjs', 'users.mjs', 'validate-email.mjs'])
    await cp(path(`test/sources/ts/fixtures/express/${file}.txt`), join(cwd, file));
  return {
    kind: 'express',
    root: '.',
    entry: 'app.mjs',
    operation: { id: 'validateEmail', path: '/api/users/validate' },
  };
};

const fastifySource = {
  kind: 'fastify',
  root: '.',
  entry: 'app.mjs',
  operations: [{ id: 'resource', path: '/x' }],
};
const fastifyApp = `import fastify from 'fastify';
const app = fastify();
app.post('/x', { schema: { response: { 201: { type: 'string' } } } }, () => {});
`;

const goSource = (kind: 'gin' | 'fiber', id: string, route: string) => ({
  kind,
  root: '.',
  operations: [{ id, path: route }],
});

const gin = async (cwd: string) => {
  await cp(path('analyzer/test/gin/testdata/gin'), join(cwd, 'gin'), { recursive: true });
  return write(
    {
      'go.mod':
        'module example.test/app\n\ngo 1.25\n\nrequire github.com/gin-gonic/gin v0.0.0\nreplace github.com/gin-gonic/gin => ./gin\n',
      'main.go': `package main

import "github.com/gin-gonic/gin"

func main() {
	r := gin.New()
	r.GET("/list", func(c *gin.Context) { c.JSON(200, gin.H{"ok": true}) })
}
`,
    },
    {
      ...goSource('gin', 'list', '/list'),
      operations: [{ id: 'list', method: 'GET', path: '/list' }],
    },
  )(cwd);
};

const fiber = async (cwd: string) => {
  await cp(path('../../tests/generation/fiber/shared-request/app'), cwd, { recursive: true });
  return goSource('fiber', 'strict', '/api/strict');
};

const adapters: readonly SourceAdapterConformanceOptions[] = [
  {
    adapter: openApiSourceAdapter,
    supported: write({ 'api.yaml': document('3.1.0') }, openapi),
    changes: { 'another response type': replace('api.yaml', 'type: string', 'type: integer') },
    unsupported: { 'a Swagger 2 document': write({ 'api.yaml': document('2.0') }, openapi) },
  },
  {
    adapter: typespecSourceAdapter,
    supported: typespec(service),
    changes: { 'another property type': replace('main.tsp', 'name: string', 'name: int32') },
    unsupported: { 'a file that does not compile': typespec(`${service}model Broken {`) },
  },
  {
    adapter: expressSourceAdapter,
    supported: express,
    changes: { 'another status': replace('validate-email.mjs', 'status(400)', 'status(422)') },
    unsupported: {
      'a route that is not there': async (cwd) => ({
        ...(await express(cwd)),
        operation: { id: 'missing', path: '/api/missing' },
      }),
    },
  },
  {
    adapter: fastifySourceAdapter,
    supported: write({ 'app.mjs': fastifyApp }, fastifySource),
    changes: { 'another response type': replace('app.mjs', "'string'", "'integer'") },
    unsupported: {
      'a route that is not there': write(
        { 'app.mjs': fastifyApp },
        { ...fastifySource, operations: [{ id: 'missing', path: '/missing' }] },
      ),
    },
  },
  {
    adapter: ginSourceAdapter,
    supported: gin,
    changes: { 'another status': replace('main.go', 'c.JSON(200', 'c.JSON(201') },
    unsupported: {
      'a route that is not there': async (cwd) => {
        await gin(cwd);
        return goSource('gin', 'missing', '/missing');
      },
    },
  },
  {
    adapter: fiberSourceAdapter,
    supported: fiber,
    changes: {
      'another status': replace('handlers.go', 'StatusUnprocessableEntity', 'StatusConflict'),
    },
    unsupported: {
      'a route that is not there': async (cwd) => {
        await fiber(cwd);
        return goSource('fiber', 'missing', '/missing');
      },
    },
  },
];

for (const options of adapters)
  describe(`the ${options.adapter.kind} source adapter`, () => {
    for (const check of conformance.source(options)) it(check.name, check.run, 120_000);
  });
