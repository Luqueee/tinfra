import { spawnSync } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { scratch } from './scratch';

const workspace = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(workspace, 'packages/cli/dist/commands/bin.js');
let root = '';
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = '';
});

async function configure(
  kind: string,
  fingerprint: string | undefined,
  duplicate = false,
): Promise<void> {
  root = scratch('.tinfra-adapter-');
  await writeFile(
    join(root, 'tinfra.config.ts'),
    `
    import { appendFileSync } from 'node:fs';
    import { defineSourceAdapter } from 'tinfra/adapters';
    import { tinfra } from 'tinfra';
    import { service } from 'tinfra/resources';
    const adapter = defineSourceAdapter({
      kind: ${JSON.stringify(duplicate ? 'express' : 'fake')}, version: '1',
      decode: (source) => source,
      fingerprint: async () => ${JSON.stringify(fingerprint) ?? 'undefined'},
      discover: async (source, context) => {
        appendFileSync(context.cwd + '/calls', JSON.stringify(source) + '\\n');
        return { diagnostics: [], contract: {
          version: 1, protocol: 'http', sources: [{ id: 'root0/api', sha256: 'a'.repeat(64) }],
          schemas: [], operations: [{ id: 'hello', method: 'POST', path: '/hello',
            parameters: [], responses: [{ status: 200 }], source: 'root0/api', pointer: '/hello' }],
        } };
      },
    });
    export default Object.assign(tinfra.bind('api',
      service({ command: ['node'], ready: { type: 'http', path: '/', timeoutMs: 1000 } }),
      { source: { kind: ${JSON.stringify(kind)}, custom: 'option' } },
    ), { adapters: [adapter] });
  `,
  );
}

function generate() {
  return spawnSync(process.execPath, [cli, 'generate', 'api'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, CI: 'true', NO_COLOR: '1' },
    timeout: 30_000,
  });
}

it('loads a third-party adapter, generates clients and reuses its fingerprint', async () => {
  await configure('fake', 'stable');
  expect(generate().status).toBe(0);
  expect(generate().status).toBe(0);
  expect((await readFile(join(root, 'calls'), 'utf8')).trim().split('\n')).toEqual([
    JSON.stringify({ kind: 'fake', custom: 'option' }),
  ]);
  expect(await readFile(join(root, '.tinfra/contracts/api.mjs'), 'utf8')).toContain('hello');
});

it('does not cache an adapter without a fingerprint', async () => {
  await configure('fake', undefined);
  expect(generate().status).toBe(0);
  expect(generate().status).toBe(0);
  expect((await readFile(join(root, 'calls'), 'utf8')).trim().split('\n')).toHaveLength(2);
});

it('rejects duplicate adapter kinds', async () => {
  await configure('express', 'stable', true);
  const result = generate();
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('Duplicate source adapter kind: express');
});

it('reports unknown kinds and available adapters', async () => {
  await configure('missing', 'stable');
  const result = generate();
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain(
    'Unknown source adapter kind: missing; known kinds: express, fastify, fiber, gin, openapi, typespec, descriptor, web, fake',
  );
});
