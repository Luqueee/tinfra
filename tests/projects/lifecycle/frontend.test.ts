import { createServer } from 'node:net';
import { existsSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { sourceAdapters } from 'tinfra/adapters';
import { inspect, manifest, probe, serviceFromStartPlan } from '@tinfra/kit';
import { scratch } from '../scratch';

const root = scratch('.tinfra-frontend-');
afterAll(() => rmSync(root, { recursive: true, force: true }));

it('starts the script on its existing port and refuses an occupied port', async () => {
  const listener = createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const address = listener.address();
  if (!address || typeof address === 'string') throw new Error('No TCP port');
  const port = address.port;
  const marker = join(root, 'started');
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      packageManager: 'npm@10.0.0',
      scripts: { dev: `node server.cjs --port ${port}` },
    }),
  );
  writeFileSync(
    join(root, 'server.cjs'),
    `
    require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'started');
    require('node:http').createServer((_, res) => res.end('ok'))
      .listen(Number(process.argv[3]), '127.0.0.1');
  `,
  );
  const facts = await inspect(root);
  const result = sourceAdapters.nextAppRouter().planStart({
    projectRoot: root,
    manager: 'npm',
    script: 'dev',
    fixedPort: port,
    evidence: facts.frontend,
  });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('No start plan');
  const declared = manifest.plan().service('web', await serviceFromStartPlan(result.plan, root));
  try {
    expect((await probe(declared, { root, confirm: true })).ok).toBe(false);
    expect(existsSync(marker)).toBe(false);
    expect(listener.listening).toBe(true);
  } finally {
    await new Promise<void>((resolve, reject) =>
      listener.close((error) => (error ? reject(error) : resolve())),
    );
  }
  expect(await probe(declared, { root, confirm: true, deadlineMs: 20_000 })).toEqual({
    ok: true,
    ready: ['web'],
  });
  expect(existsSync(marker)).toBe(true);
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(port, '127.0.0.1', resolve);
  });
  await new Promise<void>((resolve, reject) =>
    listener.close((error) => (error ? reject(error) : resolve())),
  );
}, 30_000);
