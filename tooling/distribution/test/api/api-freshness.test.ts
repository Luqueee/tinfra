import { $ } from 'bun';
import { join } from 'node:path';
import { expect, it } from 'bun:test';
import { freshApiReports } from '../../src/api';
import { createTempDirectory } from '../../src/process';

it('generates reports only after refreshing declarations', async () => {
  const root = await createTempDirectory('tinfra-api-fresh-');
  try {
    await Bun.write(
      join(root, 'package.json'),
      JSON.stringify({ workspaces: ['packages/example'] }),
    );
    await Bun.write(
      join(root, 'packages/example/package.json'),
      JSON.stringify({
        name: 'example',
        exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
      }),
    );
    const declaration = join(root, 'packages/example/dist/index.d.ts');
    await Bun.write(declaration, 'export declare const value: string;\n');
    const reports = await freshApiReports(root, async () => {
      await Bun.write(declaration, 'export declare const value: number;\n');
    });
    expect(reports[0]?.content).toContain('value: number');
  } finally {
    await $`rm -rf ${root}`.quiet();
  }
});
