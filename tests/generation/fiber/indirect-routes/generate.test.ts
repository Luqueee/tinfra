import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { importers } from 'tinfra/codegen';

const helper = new URL('../../../../packages/tinfra/analyzer/', import.meta.url);
const root = fileURLToPath(new URL('./app/server', import.meta.url));

it('imports routes registered in another package through handler factories', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'tinfra-fiber-indirect-'));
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
        { id: 'search', method: 'GET', path: '/items' },
        { id: 'create', path: '/items' },
      ],
    });
    expect(contract.operations.map(({ id, method, path }) => ({ id, method, path }))).toEqual([
      { id: 'health', method: 'GET', path: '/health' },
      { id: 'search', method: 'GET', path: '/items' },
      { id: 'create', method: 'POST', path: '/items' },
    ]);
    const search = contract.operations.find(({ id }) => id === 'search');
    expect(JSON.stringify(search)).toContain('Authorization');
    expect(JSON.stringify(search)).toContain('"q"');
    await expect(
      importers.fiber.load({
        root,
        analyzer,
        operations: [{ id: 'missing', method: 'GET', path: '/not-registered' }],
      }),
    ).rejects.toThrow(/expected one static route, found 0/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 60_000);
