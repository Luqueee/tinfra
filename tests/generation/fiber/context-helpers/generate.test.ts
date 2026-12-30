import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { importers } from 'tinfra/codegen';

const helper = new URL('../../../../packages/tinfra/analyzer/', import.meta.url);
const root = fileURLToPath(new URL('./app/server', import.meta.url));

it('follows helpers that receive the Fiber context only when their use is proven', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'tinfra-fiber-helpers-'));
  try {
    const analyzer = join(directory, 'analyzer');
    execFileSync('go', ['build', '-mod=readonly', '-o', analyzer, './cmd/tinfra-go-discovery'], {
      cwd: helper,
      timeout: 45_000,
    });
    const { contract } = await importers.fiber.load({
      root,
      analyzer,
      operations: [
        { id: 'health', method: 'GET', path: '/health' },
        { id: 'create', path: '/items' },
      ],
    });
    expect(contract.operations.map(({ id, method, path }) => ({ id, method, path }))).toEqual([
      { id: 'health', method: 'GET', path: '/health' },
      { id: 'create', method: 'POST', path: '/items' },
    ]);
    const create = JSON.stringify(contract.operations.find(({ id }) => id === 'create'));
    expect(create).toContain('"requestBody":{"required":true');
    expect(create).toContain('"status":400,"schema":"root0/handlers/helpers.go#');
    expect(create).toContain('"status":200,"schema":"root0/handlers/handlers.go#');
    await expect(
      importers.fiber.load({
        root,
        analyzer,
        operations: [{ id: 'dynamic', method: 'GET', path: '/dynamic' }],
      }),
    ).rejects.toThrow(/context helper sendDynamic is generic/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 60_000);
