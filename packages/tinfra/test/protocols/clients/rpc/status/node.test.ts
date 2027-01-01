import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { it } from 'vitest';

// The suite runs on Bun. The `vitest` command runs on Node, and fails on an unhandled rejection.
it(
  'ends gRPC calls the same way on Node, with no late rejection',
  { timeout: 60_000 },
  async () => {
    const files = ['status.test.ts', 'managed.test.ts', '../stream'].map((file) =>
      resolve(import.meta.dirname, file),
    );
    await promisify(execFile)(
      'node',
      [resolve('node_modules/vitest/vitest.mjs'), 'run', ...files],
      {
        env: { ...process.env, NO_COLOR: '1' },
      },
    );
  },
);
