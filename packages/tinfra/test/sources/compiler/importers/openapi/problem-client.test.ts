import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { generateClient } from '../../../../../src/artifacts';
import { importOpenApi } from '../../../../../src/sources/compiler/importers/openapi';

const problem = { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] };
const document = {
  openapi: '3.1.0',
  paths: {
    '/items': {
      post: {
        operationId: 'create',
        responses: {
          201: { description: 'created' },
          409: {
            description: 'conflict',
            content: { 'application/problem+json': { schema: problem } },
          },
        },
      },
    },
  },
};

it('decodes a Problem Details failure with a generated client', async () => {
  // Inside the package, so the generated imports resolve.
  const root = await mkdtemp(fileURLToPath(new URL('../../../../../generated-', import.meta.url)));
  try {
    const input = join(root, 'api.json');
    await writeFile(input, JSON.stringify(document));
    const { files } = await generateClient(await importOpenApi(input, { roots: [root] }));
    for (const [name, content] of Object.entries(files)) {
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), content);
    }
    const entry = Object.keys(files).find((name) => name.endsWith('create.ts'));
    if (entry === undefined) throw new Error('Missing generated operation');
    const runner = join(root, 'runner.ts');
    await writeFile(
      runner,
      `import { createClient } from './${entry}';
const client = createClient({
  baseUrl: 'http://example.test',
  fetch: async () =>
    new Response('{"title":"Taken"}', {
      status: 409,
      headers: { 'content-type': 'application/problem+json' },
    }),
});
const { ok, status, data } = await client.result.create({});
console.log(JSON.stringify({ ok, status, data }));
`,
    );
    const { stdout } = await promisify(execFile)(process.execPath, [runner]);
    expect(JSON.parse(stdout)).toEqual({ ok: false, status: 409, data: { title: 'Taken' } });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
