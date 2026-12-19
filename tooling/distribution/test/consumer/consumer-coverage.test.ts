import { $ } from 'bun';
import { join } from 'node:path';
import { expect, it } from 'bun:test';
import { checkConsumerCoverage } from '../../src/consumer';
import { createTempDirectory } from '../../src/process';

it('rejects a public export or entry missing from installed consumer coverage', async () => {
  const root = await createTempDirectory('tinfra-coverage-');
  try {
    await Bun.write(
      join(root, 'packages/example/dist/index.d.ts'),
      'export declare const value: number;\nexport interface Item { value: number }\n',
    );
    const packages = [
      {
        name: 'example',
        path: 'packages/example',
        dependencies: [],
        entries: [
          {
            name: '.',
            source: 'packages/example/src/index.ts',
            output: 'packages/example/dist/index.js',
          },
        ],
      },
    ];
    expect(() =>
      checkConsumerCoverage(
        root,
        packages,
        "import { value } from 'example';",
        "import { value } from 'example';",
      ),
    ).toThrow();
    expect(() =>
      checkConsumerCoverage(
        root,
        packages,
        "import { value } from 'example'; import type { Item } from 'example';",
        "import { value } from 'example';",
      ),
    ).not.toThrow();
  } finally {
    await $`rm -rf ${root}`.quiet();
  }
});
